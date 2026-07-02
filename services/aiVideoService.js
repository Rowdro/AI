// Optional integration with Replicate (https://replicate.com) for genuine
// AI-generated video from a text prompt or a source image.
//
// This is OFF by default. RowVid AI's built-in FFmpeg engine (services/videoGenerator.js)
// works with zero external cost or API keys. This file only activates if the
// server owner sets REPLICATE_API_TOKEN in .env, for users who want true
// generative AI video instead of the built-in animated/slideshow engine.

const REPLICATE_API = 'https://api.replicate.com/v1/predictions';

// A general-purpose, actively maintained image/text-to-video model on Replicate.
// The owner can swap this version id for any other Replicate video model.
const DEFAULT_MODEL_VERSION = process.env.REPLICATE_MODEL_VERSION ||
  'stability-ai/stable-video-diffusion';

function isEnabled() {
  return Boolean(process.env.REPLICATE_API_TOKEN);
}

async function createPrediction({ prompt, imageUrl }) {
  if (!isEnabled()) {
    throw new Error('AI video provider is not configured. Add REPLICATE_API_TOKEN to enable it.');
  }

  const input = imageUrl ? { image: imageUrl } : { prompt };

  const resp = await fetch(REPLICATE_API, {
    method: 'POST',
    headers: {
      Authorization: `Token ${process.env.REPLICATE_API_TOKEN}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ version: DEFAULT_MODEL_VERSION, input })
  });

  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`Replicate API error: ${resp.status} ${text}`);
  }

  return resp.json(); // caller should poll prediction.urls.get until status is 'succeeded'
}

async function getPrediction(id) {
  const resp = await fetch(`${REPLICATE_API}/${id}`, {
    headers: { Authorization: `Token ${process.env.REPLICATE_API_TOKEN}` }
  });
  if (!resp.ok) throw new Error(`Replicate API error: ${resp.status}`);
  return resp.json();
}

module.exports = { isEnabled, createPrediction, getPrediction };
