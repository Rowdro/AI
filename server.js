require('dotenv').config();
const express = require('express');
const path = require('path');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const morgan = require('morgan');
const session = require('express-session');
const passport = require('./config/passport');
const { apiLimiter } = require('./middleware/rateLimiter');

// Fail fast if critical secrets are missing in production
if (process.env.NODE_ENV === 'production') {
  ['JWT_SECRET', 'SESSION_SECRET'].forEach((key) => {
    if (!process.env[key] || process.env[key].includes('change_this')) {
      console.error(`FATAL: ${key} is not set to a secure value. Refusing to start in production.`);
      process.exit(1);
    }
  });
}

const authRoutes = require('./routes/auth');
const videoRoutes = require('./routes/video');
const adminRoutes = require('./routes/admin');

const app = express();
app.set('trust proxy', 1); // needed for correct secure cookies behind a reverse proxy (Render/Railway/Heroku etc.)

// ---------- Security headers ----------
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
      mediaSrc: ["'self'", 'blob:'],
      connectSrc: ["'self'"],
      frameAncestors: ["'none'"]
    }
  },
  crossOriginResourcePolicy: { policy: 'same-site' }
}));

app.use(cors({
  origin: process.env.APP_URL || true,
  credentials: true
}));

app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(cookieParser());

// Session is only used transiently during the Google OAuth handshake (state param)
app.use(session({
  secret: process.env.SESSION_SECRET || 'insecure_dev_secret',
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 10 * 60 * 1000
  }
}));
app.use(passport.initialize());

// ---------- General API rate limiting ----------
app.use('/api/', apiLimiter);

// ---------- Routes ----------
app.use('/api/auth', authRoutes);
app.use('/api/video', videoRoutes);
app.use('/api/admin', adminRoutes);

app.get('/api/health', (req, res) => res.json({ ok: true, name: 'RowVid AI' }));

// ---------- Static frontend ----------
app.use(express.static(path.join(__dirname, 'public'), { index: 'index.html' }));

// ---------- 404 for unmatched API routes ----------
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// ---------- Central error handler (never leak stack traces to clients) ----------
app.use((err, req, res, next) => {
  console.error(err);
  if (err && err.message && err.message.includes('Only JPG, PNG or WEBP')) {
    return res.status(400).json({ error: err.message });
  }
  if (err && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: 'File too large' });
  }
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`RowVid AI server running on port ${PORT}`);
});
