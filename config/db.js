const path = require('path');
const low = require('lowdb');
const FileSync = require('lowdb/adapters/FileSync');

const dbFile = path.join(__dirname, '..', 'data', 'db.json');
const adapter = new FileSync(dbFile);
const db = low(adapter);

// Default schema
db.defaults({
  users: [],       // { id, name, email, passwordHash|null, googleId|null, role: 'user'|'admin'|'owner', createdAt, avatar }
  jobs: [],         // { id, userId, type, status, prompt, inputFiles, outputFile, createdAt, updatedAt, error }
  loginAttempts: [] // { email, count, lockedUntil }
}).write();

module.exports = db;
