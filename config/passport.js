const passport = require('passport');
const { v4: uuidv4 } = require('uuid');
const GoogleStrategy = require('passport-google-oauth20').Strategy;
const db = require('./db');

const OWNER_EMAIL = (process.env.OWNER_EMAIL || '').toLowerCase().trim();

function roleForEmail(email) {
  return email && email.toLowerCase().trim() === OWNER_EMAIL ? 'owner' : 'user';
}

// Only wire up Google OAuth if credentials are actually provided.
// This lets the app boot and run (email/password auth still works)
// even before Google credentials are configured.
if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
  passport.use(new GoogleStrategy(
    {
      clientID: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      callbackURL: `${process.env.APP_URL}/api/auth/google/callback`,
      state: true
    },
    (accessToken, refreshToken, profile, done) => {
      try {
        const email = (profile.emails && profile.emails[0] && profile.emails[0].value || '').toLowerCase();
        if (!email) return done(new Error('Google account has no email'), null);

        let user = db.get('users').find({ googleId: profile.id }).value()
          || db.get('users').find({ email }).value();

        if (user) {
          // Link google id if the account was originally created with a password
          if (!user.googleId) {
            db.get('users').find({ id: user.id }).assign({ googleId: profile.id }).write();
          }
          // Owner email always stays/becomes owner even if role drifted
          if (email === OWNER_EMAIL && user.role !== 'owner') {
            db.get('users').find({ id: user.id }).assign({ role: 'owner' }).write();
          }
          user = db.get('users').find({ id: user.id }).value();
          return done(null, user);
        }

        const newUser = {
          id: uuidv4(),
          name: profile.displayName || email.split('@')[0],
          email,
          passwordHash: null,
          googleId: profile.id,
          role: roleForEmail(email),
          avatar: (profile.photos && profile.photos[0] && profile.photos[0].value) || null,
          createdAt: new Date().toISOString()
        };
        db.get('users').push(newUser).write();
        return done(null, newUser);
      } catch (err) {
        return done(err, null);
      }
    }
  ));
}

module.exports = passport;
