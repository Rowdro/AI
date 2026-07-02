const express = require('express');
const { body, validationResult } = require('express-validator');
const db = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { requireAdmin, requireOwner } = require('../middleware/admin');

const router = express.Router();

function publicUser(u) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    provider: u.googleId ? 'google' : 'password',
    createdAt: u.createdAt
  };
}

// ---------- Dashboard stats (any admin/owner) ----------
router.get('/stats', requireAuth, requireAdmin, (req, res) => {
  const users = db.get('users').value();
  const jobs = db.get('jobs').value();
  res.json({
    totalUsers: users.length,
    totalAdmins: users.filter((u) => u.role === 'admin' || u.role === 'owner').length,
    totalVideos: jobs.length,
    videosDone: jobs.filter((j) => j.status === 'done').length,
    videosFailed: jobs.filter((j) => j.status === 'failed').length,
    videosProcessing: jobs.filter((j) => j.status === 'processing').length
  });
});

// ---------- List all users (any admin/owner) ----------
router.get('/users', requireAuth, requireAdmin, (req, res) => {
  const users = db.get('users').value().map(publicUser);
  res.json({ users });
});

// ---------- Promote a user to admin (OWNER ONLY) ----------
router.post(
  '/users/:id/promote',
  requireAuth,
  requireOwner,
  (req, res) => {
    const target = db.get('users').find({ id: req.params.id }).value();
    if (!target) return res.status(404).json({ error: 'User not found' });
    if (target.role === 'owner') return res.status(400).json({ error: 'Cannot change the owner\'s role' });

    db.get('users').find({ id: target.id }).assign({ role: 'admin' }).write();
    res.json({ ok: true, user: publicUser(db.get('users').find({ id: target.id }).value()) });
  }
);

// ---------- Demote an admin back to regular user (OWNER ONLY) ----------
router.post(
  '/users/:id/demote',
  requireAuth,
  requireOwner,
  (req, res) => {
    const target = db.get('users').find({ id: req.params.id }).value();
    if (!target) return res.status(404).json({ error: 'User not found' });
    if (target.role === 'owner') return res.status(400).json({ error: 'Cannot change the owner\'s role' });

    db.get('users').find({ id: target.id }).assign({ role: 'user' }).write();
    res.json({ ok: true, user: publicUser(db.get('users').find({ id: target.id }).value()) });
  }
);

// ---------- Delete a user (OWNER ONLY) ----------
router.delete('/users/:id', requireAuth, requireOwner, (req, res) => {
  const target = db.get('users').find({ id: req.params.id }).value();
  if (!target) return res.status(404).json({ error: 'User not found' });
  if (target.role === 'owner') return res.status(400).json({ error: 'Cannot delete the owner account' });

  db.get('users').remove({ id: target.id }).write();
  db.get('jobs').remove({ userId: target.id }).write();
  res.json({ ok: true });
});

// ---------- All video jobs across all users (any admin/owner) ----------
router.get('/videos', requireAuth, requireAdmin, (req, res) => {
  const jobs = db.get('jobs').orderBy(['createdAt'], ['desc']).value();
  const users = db.get('users').value();
  const enriched = jobs.map((j) => ({
    ...j,
    userEmail: (users.find((u) => u.id === j.userId) || {}).email || 'unknown'
  }));
  res.json({ jobs: enriched });
});

module.exports = router;
