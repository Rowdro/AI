const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const { body, validationResult } = require('express-validator');

const db = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { videoLimiter } = require('../middleware/rateLimiter');
const { generateVideo } = require('../services/videoGenerator');
const aiVideo = require('../services/aiVideoService');

const router = express.Router();

const UPLOAD_DIR = path.join(__dirname, '..', 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const MAX_MB = parseInt(process.env.MAX_UPLOAD_MB || '15', 10);
const ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp'];

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${uuidv4()}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_MB * 1024 * 1024, files: 10 },
  fileFilter: (req, file, cb) => {
    if (!ALLOWED_MIME.includes(file.mimetype)) {
      return cb(new Error('Only JPG, PNG or WEBP images are allowed'));
    }
    cb(null, true);
  }
});

// ---------- Create a video job (normal or animated) ----------
router.post(
  '/generate',
  requireAuth,
  videoLimiter,
  upload.array('images', 10),
  [
    body('mode').isIn(['normal', 'animated']).withMessage('mode must be "normal" or "animated"'),
    body('scenes').notEmpty().withMessage('At least one scene with text is required')
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      // clean up any uploaded files if validation fails
      (req.files || []).forEach((f) => fs.unlink(f.path, () => {}));
      return res.status(400).json({ error: errors.array()[0].msg });
    }

    let scenesInput;
    try {
      scenesInput = JSON.parse(req.body.scenes);
      if (!Array.isArray(scenesInput) || scenesInput.length === 0) throw new Error();
    } catch (e) {
      (req.files || []).forEach((f) => fs.unlink(f.path, () => {}));
      return res.status(400).json({ error: 'scenes must be a JSON array of { text, imageIndex?, durationSec? }' });
    }
    if (scenesInput.length > 15) {
      return res.status(400).json({ error: 'Maximum 15 scenes per video' });
    }

    const files = req.files || [];
    const animated = req.body.mode === 'animated';

    const jobId = uuidv4();
    const job = {
      id: jobId,
      userId: req.user.id,
      type: animated ? 'animated' : 'normal',
      status: 'processing',
      scenesCount: scenesInput.length,
      outputFile: null,
      error: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    db.get('jobs').push(job).write();

    // Respond immediately with the job id; render in the background
    res.status(202).json({ jobId, status: 'processing' });

    try {
      const scenes = scenesInput.map((s) => {
        const text = String(s.text || '').slice(0, 300); // guard against absurd input
        const durationSec = Math.min(Math.max(Number(s.durationSec) || 4, 2), 10);
        let imagePath = null;
        if (typeof s.imageIndex === 'number' && files[s.imageIndex]) {
          imagePath = files[s.imageIndex].path;
        }
        return { text, durationSec, imagePath };
      });

      const outFileName = `${jobId}.mp4`;
      await generateVideo({ scenes, animated, outFileName });

      db.get('jobs').find({ id: jobId }).assign({
        status: 'done',
        outputFile: outFileName,
        updatedAt: new Date().toISOString()
      }).write();
    } catch (err) {
      db.get('jobs').find({ id: jobId }).assign({
        status: 'failed',
        error: err.message || 'Video generation failed',
        updatedAt: new Date().toISOString()
      }).write();
    } finally {
      files.forEach((f) => fs.unlink(f.path, () => {}));
    }
  }
);

// ---------- Job status ----------
router.get('/status/:jobId', requireAuth, (req, res) => {
  const job = db.get('jobs').find({ id: req.params.jobId }).value();
  if (!job || (job.userId !== req.user.id && req.user.role === 'user')) {
    return res.status(404).json({ error: 'Job not found' });
  }
  res.json({ job });
});

// ---------- List my videos ----------
router.get('/my', requireAuth, (req, res) => {
  const jobs = db.get('jobs')
    .filter({ userId: req.user.id })
    .orderBy(['createdAt'], ['desc'])
    .value();
  res.json({ jobs });
});

// ---------- Download / stream a finished video (owner only) ----------
router.get('/download/:jobId', requireAuth, (req, res) => {
  const job = db.get('jobs').find({ id: req.params.jobId }).value();
  if (!job) return res.status(404).json({ error: 'Not found' });
  if (job.userId !== req.user.id && req.user.role === 'user') {
    return res.status(403).json({ error: 'Not authorized' });
  }
  if (job.status !== 'done' || !job.outputFile) {
    return res.status(409).json({ error: 'Video is not ready yet' });
  }
  const filePath = path.join(__dirname, '..', 'output', job.outputFile);
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'File missing on server' });
  res.sendFile(filePath);
});

// ---------- AI provider status (for the UI to know if the optional AI mode is available) ----------
router.get('/ai-status', requireAuth, (req, res) => {
  res.json({ enabled: aiVideo.isEnabled() });
});

module.exports = router;
