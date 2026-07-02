const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const ffmpeg = require('fluent-ffmpeg');
const ffmpegStatic = require('ffmpeg-static');

ffmpeg.setFfmpegPath(ffmpegStatic);

const OUTPUT_DIR = path.join(__dirname, '..', 'output');
const TMP_ROOT = path.join(__dirname, '..', 'data', 'tmp');
const FONT_PATH = path.join(__dirname, '..', 'assets', 'fonts', 'DejaVuSans-Bold.ttf');

const W = 1080, H = 1080, FPS = 30;

const PALETTES = [
  ['1e1b4b', '6d28d9'],
  ['0c4a6e', '0ea5e9'],
  ['7c2d12', 'f97316'],
  ['111827', '4b5563'],
  ['831843', 'db2777']
];

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

// Escapes a filesystem path for safe use inside an ffmpeg filter argument
function escapeFilterPath(p) {
  return p.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, "\\'");
}

// Word-wraps text into lines that roughly fit the target pixel width,
// using a rough average-character-width heuristic (DejaVu Sans Bold ~0.56em).
function wrapText(text, fontSize, maxWidthPx) {
  const avgCharWidth = fontSize * 0.56;
  const maxChars = Math.max(6, Math.floor(maxWidthPx / avgCharWidth));
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (test.length > maxChars && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 4); // cap at 4 lines so captions never overwhelm the frame
}

function buildDrawtext(textFilePath, fontSize) {
  const font = escapeFilterPath(FONT_PATH);
  const txt = escapeFilterPath(textFilePath);
  return (
    `drawtext=fontfile='${font}':textfile='${txt}':reload=0:` +
    `fontsize=${fontSize}:fontcolor=white:line_spacing=10:` +
    `box=1:boxcolor=black@0.45:boxborderw=22:` +
    `x=(w-text_w)/2:y=h-th-90`
  );
}

/**
 * Renders a single scene to its own mp4 file.
 */
function renderScene({ imagePath, text, durationSec, animated, sceneIndex, tmpDir }) {
  return new Promise((resolve, reject) => {
    const outPath = path.join(tmpDir, `scene_${String(sceneIndex).padStart(3, '0')}.mp4`);
    const textFilePath = path.join(tmpDir, `caption_${sceneIndex}.txt`);
    const lines = wrapText(text || '', 52, W - 140);
    fs.writeFileSync(textFilePath, lines.join('\n'), 'utf8');

    const command = ffmpeg();
    const totalFrames = Math.round(durationSec * FPS);
    const filters = [];

    if (imagePath && fs.existsSync(imagePath)) {
      command.input(imagePath).inputOptions(['-loop 1']);
      filters.push(`scale=${W}:${H}:force_original_aspect_ratio=increase`, `crop=${W}:${H}`);
      if (animated) {
        filters.push(
          `zoompan=z='min(zoom+0.0015,1.15)':d=${totalFrames}:s=${W}x${H}:fps=${FPS}`
        );
      }
    } else {
      const [c1, c2] = PALETTES[sceneIndex % PALETTES.length];
      // Diagonal gradient built from two color sources blended together
      command
        .input(`color=c=0x${c1}:s=${W}x${H}:d=${durationSec}:r=${FPS}`).inputOptions(['-f lavfi'])
        .input(`color=c=0x${c2}:s=${W}x${H}:d=${durationSec}:r=${FPS}`).inputOptions(['-f lavfi']);
    }

    filters.push(buildDrawtext(textFilePath, 52));

    if (imagePath && fs.existsSync(imagePath)) {
      command.complexFilter([{ filter: filters.join(','), inputs: '0:v', outputs: 'v' }], 'v');
    } else {
      // blend the two gradient color sources with a moving offset for gentle motion when animated
      const blendExpr = animated
        ? `blend=all_expr='A*(1-T/${durationSec})+B*(T/${durationSec})'`
        : `blend=all_expr='A*0.5+B*0.5'`;
      command.complexFilter(
        [
          { filter: blendExpr, inputs: ['0:v', '1:v'], outputs: 'bg' },
          { filter: filters.join(','), inputs: 'bg', outputs: 'v' }
        ],
        'v'
      );
    }

    command
      .outputOptions([
        `-t ${durationSec}`,
        `-r ${FPS}`,
        '-c:v libx264',
        '-preset veryfast',
        '-pix_fmt yuv420p'
      ])
      .on('error', (err) => reject(new Error(`Scene ${sceneIndex} render failed: ${err.message}`)))
      .on('end', () => resolve(outPath))
      .save(outPath);
  });
}

function concatScenes(scenePaths, outPath) {
  return new Promise((resolve, reject) => {
    const listPath = path.join(path.dirname(scenePaths[0]), 'list.txt');
    const listContent = scenePaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n');
    fs.writeFileSync(listPath, listContent, 'utf8');

    ffmpeg()
      .input(listPath)
      .inputOptions(['-f concat', '-safe 0'])
      .outputOptions(['-c copy', '-movflags +faststart'])
      .on('error', (err) => reject(new Error(`Final render failed: ${err.message}`)))
      .on('end', resolve)
      .save(outPath);
  });
}

/**
 * Main entry point.
 * scenes: [{ imagePath?: string, text: string, durationSec?: number }]
 * animated: boolean - Ken Burns motion vs static slideshow
 * outFileName: string
 */
async function generateVideo({ scenes, animated = false, outFileName }) {
  ensureDir(OUTPUT_DIR);
  ensureDir(TMP_ROOT);

  const tmpDir = path.join(TMP_ROOT, uuidv4());
  ensureDir(tmpDir);

  try {
    const scenePaths = [];
    for (let i = 0; i < scenes.length; i++) {
      const scene = scenes[i];
      const duration = Math.min(Math.max(scene.durationSec || 4, 2), 10);
      const outPath = await renderScene({
        imagePath: scene.imagePath || null,
        text: scene.text || '',
        durationSec: duration,
        animated,
        sceneIndex: i,
        tmpDir
      });
      scenePaths.push(outPath);
    }

    const finalOut = path.join(OUTPUT_DIR, outFileName);
    if (scenePaths.length === 1) {
      fs.copyFileSync(scenePaths[0], finalOut);
    } else {
      await concatScenes(scenePaths, finalOut);
    }
    return finalOut;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

module.exports = { generateVideo, OUTPUT_DIR };
