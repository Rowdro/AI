# RowVid AI

Turn text and images into video, right from the browser. RowVid AI renders two kinds of video:

- **Normal video** — a clean static slideshow: your images (or gradient backgrounds, if you skip images) with text captions.
- **Animated video** — the same thing, plus motion: a slow Ken Burns zoom/pan on images and subtle motion on text-only scenes.

It ships with secure email/password accounts, Google sign-in, and an admin panel that only the site owner can grant access to.

> **A note on scope, read this first:** RowVid AI's built-in engine does *not* use a trained AI video-generation model — it renders your text and images into video using FFmpeg, entirely on your own server, at zero API cost. That's what makes "normal" and "animated" video generation work reliably out of the box. True from-a-prompt AI video generation (like Sora/Runway/Pika) requires a massive trained model that can't be self-hosted from scratch. If you want that, `services/aiVideoService.js` has a ready-made, optional integration with [Replicate](https://replicate.com) — just add your own `REPLICATE_API_TOKEN` and wire it into a new route when you're ready.

---

## What's included

- **Accounts**: register/login with email + password (bcrypt-hashed, 12 rounds), or Google OAuth. JWT stored in an httpOnly, sameSite cookie.
- **Video engine**: `services/videoGenerator.js` — pure FFmpeg (via `fluent-ffmpeg` + `ffmpeg-static`, no native build dependencies), scene-by-scene rendering with text wrapping, caption boxes, Ken Burns zoom, gradient fallback backgrounds, and concatenation.
- **Admin panel**: any account can be promoted to `admin` by the `owner`. Only the `owner` (set via `OWNER_EMAIL` in `.env`) can promote, demote, or delete accounts. Admins can view platform-wide stats and every rendered video; only the owner can manage people.
- **Security**: Helmet security headers + CSP, rate limiting on auth and rendering endpoints, input validation (`express-validator`), upload MIME/size checks, generic auth error messages (no user enumeration), secrets validated at boot in production.
- **Storage**: a simple JSON file database (`lowdb`) — no external database server to set up. Swap it for Postgres/Mongo later if you outgrow it; every query goes through `config/db.js`.

---

## Project layout

```
rowvid-ai/
├── server.js              # Express app, security middleware, route mounting
├── config/
│   ├── db.js               # lowdb JSON database
│   └── passport.js         # Google OAuth strategy
├── middleware/
│   ├── auth.js              # JWT verification
│   ├── admin.js              # admin/owner role gates
│   └── rateLimiter.js
├── routes/
│   ├── auth.js               # register/login/logout/Google OAuth/me
│   ├── video.js               # upload, generate, status, download
│   └── admin.js                # user management, stats
├── services/
│   ├── videoGenerator.js        # the real video rendering engine (FFmpeg)
│   └── aiVideoService.js         # optional Replicate integration (off by default)
├── public/                        # the frontend (plain HTML/CSS/JS, no build step)
├── assets/fonts/                   # bundled font used for video captions
├── data/db.json                     # JSON database (auto-created)
├── uploads/                          # temp image uploads (auto-cleaned per job)
└── output/                            # rendered .mp4 files
```

---

## Local setup

**Requirements:** Node.js 18+. No system-level FFmpeg install needed — `ffmpeg-static` downloads a portable binary during `npm install`.

```bash
cd rowvid-ai
cp .env.example .env
# edit .env: set JWT_SECRET, SESSION_SECRET, CSRF_SECRET (use `openssl rand -hex 32` for each),
# and OWNER_EMAIL to the email address you'll sign up with.
npm install
npm start
```

Visit `http://localhost:3000`. Register using the email you put in `OWNER_EMAIL` — that account automatically becomes the permanent **owner**, with access to `/admin.html`.

---

## Setting up Google sign-in

1. Go to the [Google Cloud Console credentials page](https://console.cloud.google.com/apis/credentials).
2. Create an **OAuth 2.0 Client ID** (type: Web application).
3. Add an authorized redirect URI: `https://your-domain.com/api/auth/google/callback` (or `http://localhost:3000/api/auth/google/callback` for local dev).
4. Copy the client ID and secret into `.env` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
5. Restart the server. The "Continue with Google" button on the login/register pages will now work; until then it shows a friendly error instead of crashing.

---

## The admin panel

- Whoever signs up (or logs in via Google) with the email in `OWNER_EMAIL` becomes the **owner** — permanently, and automatically. There is exactly one owner.
- From `/admin.html`, the owner can promote any other account to **admin**, demote them back, or delete accounts.
- **Admins** can see platform stats and every rendered video across all users, but cannot manage other accounts — only the owner can do that. This is enforced on the server (`middleware/admin.js`), not just hidden in the UI, so it can't be bypassed by calling the API directly.
- To hand admin access to someone: have them register/log in normally first, then promote them from the Users table in the admin panel.

---

## Deployment

This is a standard Node.js + Express app with local file storage (uploads/output/database), so it needs a host with a **persistent writable filesystem** — not a stateless serverless function host like Vercel's default functions. Good fits:

- **Render** (Web Service, free tier works for testing)
- **Railway**
- **A VPS** (DigitalOcean, Linode, Hetzner, etc.) via PM2 or Docker
- **Fly.io** with a persistent volume

General steps (Render/Railway, both similar):
1. Push this project to a GitHub repo.
2. Create a new Web Service from that repo.
3. Build command: `npm install`. Start command: `npm start`.
4. Add all the variables from `.env.example` in the host's environment variable settings — **use strong random values for `JWT_SECRET`, `SESSION_SECRET`, `CSRF_SECRET`**, and set `APP_URL` to your real deployed URL (needed for correct Google OAuth callbacks and secure cookies).
5. Set `NODE_ENV=production`. The server refuses to boot in production with placeholder secrets, by design.
6. Attach a persistent disk/volume mounted so `data/`, `uploads/`, and `output/` survive restarts (otherwise the database and rendered videos disappear on every redeploy).
7. Update your Google OAuth redirect URI to match the deployed `APP_URL`.

For higher video traffic, consider moving rendered files to S3/Cloud Storage and swapping `lowdb` for a real database — the code is organized (routes → services/db) specifically so those are contained swaps.

---

## Extending it

- **Real AI-generated video**: `services/aiVideoService.js` is a ready-made Replicate client. Add a route that calls `createPrediction()`, polls `getPrediction()`, downloads the result into `output/`, and marks the job `done` the same way `routes/video.js` does for the built-in engine.
- **Background music / voiceover**: FFmpeg can mix an audio track into the final concat step in `services/videoGenerator.js`.
- **More export sizes**: change `W`/`H` in `services/videoGenerator.js` (currently a 1080×1080 square, good for most social platforms) or add a size option per job.
