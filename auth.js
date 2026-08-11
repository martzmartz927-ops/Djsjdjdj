const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('./db');
const { genId, signToken, requireAuth, TOKEN_COOKIE } = require('./utils');

const router = express.Router();

const COOKIE_OPTS = {
  httpOnly: true,
  sameSite: 'lax',
  maxAge: 30 * 24 * 60 * 60 * 1000
};

function publicUser(row) {
  return {
    id: row.id,
    username: row.username,
    avatar: row.avatar,
    friendRequestsEnabled: !!row.friend_requests_enabled,
    tradeRequestsEnabled: !!row.trade_requests_enabled
  };
}

// Та же логика оценки, что и на клиенте для живого индикатора — слабый
// пароль нельзя протащить в обход UI.
function scorePassword(pw) {
  let score = 0;
  if (pw.length >= 6) score++;
  if (pw.length >= 10) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
  if (/\d/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  if (score <= 2) return 'weak';
  if (score <= 3) return 'medium';
  return 'strong';
}

router.post('/register', (req, res) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');

  if (username.length < 3) {
    return res.status(400).json({ error: 'username_too_short' });
  }
  if (!/^[\p{L}\p{N}_]+$/u.test(username)) {
    return res.status(400).json({ error: 'username_invalid_chars' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'password_too_short' });
  }

  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
  if (existing) {
    return res.status(409).json({ error: 'username_taken' });
  }

  const id = genId('u');
  const passwordHash = bcrypt.hashSync(password, 10);
  db.prepare(`
    INSERT INTO users (id, username, password_hash, avatar, friend_requests_enabled, trade_requests_enabled, created_at)
    VALUES (?, ?, ?, NULL, 1, 1, ?)
  `).run(id, username, passwordHash, Date.now());

  db.prepare('INSERT INTO notifications (id, user_id, text, created_at) VALUES (?, ?, ?, ?)')
    .run(genId('n'), id, 'კეთილი იყოს თქვენი მობრძანება GeManga-ში!', Date.now());

  const token = signToken(id);
  res.cookie(TOKEN_COOKIE, token, COOKIE_OPTS);
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  res.json({ token, user: publicUser(row), passwordStrength: scorePassword(password) });
});

router.post('/login', (req, res) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');

  const row = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
  if (!row || !bcrypt.compareSync(password, row.password_hash)) {
    return res.status(401).json({ error: 'invalid_credentials' });
  }

  const token = signToken(row.id);
  res.cookie(TOKEN_COOKIE, token, COOKIE_OPTS);
  res.json({ token, user: publicUser(row) });
});

router.post('/logout', (req, res) => {
  res.clearCookie(TOKEN_COOKIE);
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.userId);
  if (!row) return res.status(404).json({ error: 'not_found' });
  res.json({ user: publicUser(row) });
});

module.exports = router;
