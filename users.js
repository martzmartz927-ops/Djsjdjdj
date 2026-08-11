const express = require('express');
const multer = require('multer');
const path = require('path');
const db = require('./db');
const PATHS = require('./paths');
const { genId, requireAuth } = require('./utils');

const router = express.Router();

// Все загруженные файлы (аватары/обложки/страницы) лежат в одной
// плоской DATA_DIR с префиксом имени файла — без подпапок.
const upload = multer({
  storage: multer.diskStorage({
    destination: PATHS.dataDir,
    filename: (req, file, cb) => cb(null, 'av_' + genId('f') + path.extname(file.originalname || '.jpg'))
  }),
  limits: { fileSize: 5 * 1024 * 1024 }
});

function publicUser(row) {
  return {
    id: row.id,
    username: row.username,
    avatar: row.avatar,
    friendRequestsEnabled: !!row.friend_requests_enabled,
    tradeRequestsEnabled: !!row.trade_requests_enabled
  };
}

router.get('/', (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  if (!q) return res.json({ users: [] });
  const rows = db.prepare('SELECT * FROM users WHERE LOWER(username) LIKE ? ORDER BY username ASC LIMIT 30').all(`%${q}%`);
  res.json({ users: rows.map(publicUser) });
});

router.get('/me', requireAuth, (req, res) => {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.userId);
  res.json({ user: publicUser(row) });
});

router.patch('/me', requireAuth, (req, res) => {
  const fields = [];
  const values = [];

  if (typeof req.body.friendRequestsEnabled === 'boolean') {
    fields.push('friend_requests_enabled = ?');
    values.push(req.body.friendRequestsEnabled ? 1 : 0);
  }
  if (typeof req.body.tradeRequestsEnabled === 'boolean') {
    fields.push('trade_requests_enabled = ?');
    values.push(req.body.tradeRequestsEnabled ? 1 : 0);
  }
  if (typeof req.body.username === 'string') {
    const uname = req.body.username.trim();
    if (uname.length < 3) return res.status(400).json({ error: 'username_too_short' });
    const clash = db.prepare('SELECT id FROM users WHERE username = ? AND id != ?').get(uname, req.userId);
    if (clash) return res.status(409).json({ error: 'username_taken' });
    fields.push('username = ?');
    values.push(uname);
  }

  if (fields.length > 0) {
    values.push(req.userId);
    db.prepare(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`).run(...values);
  }

  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.userId);
  res.json({ user: publicUser(row) });
});

router.post('/me/avatar', requireAuth, upload.single('avatar'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'no_file' });
  const url = `/files/${req.file.filename}`;
  db.prepare('UPDATE users SET avatar = ? WHERE id = ?').run(url, req.userId);
  res.json({ avatar: url });
});

router.get('/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'not_found' });
  res.json({ user: publicUser(row) });
});

router.get('/:id/friends', (req, res) => {
  const rows = db.prepare(`
    SELECT u.* FROM friends f JOIN users u ON u.id = f.friend_id WHERE f.user_id = ?
  `).all(req.params.id);
  res.json({ friends: rows.map(publicUser) });
});

/* ---- Заявки в друзья ---- */

router.post('/:id/friend-request', requireAuth, (req, res) => {
  const toUserId = req.params.id;
  if (toUserId === req.userId) return res.status(400).json({ error: 'cannot_friend_self' });

  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(toUserId);
  if (!target) return res.status(404).json({ error: 'not_found' });
  if (!target.friend_requests_enabled) return res.status(403).json({ error: 'requests_disabled' });

  const alreadyFriends = db.prepare('SELECT 1 FROM friends WHERE user_id = ? AND friend_id = ?').get(req.userId, toUserId);
  if (alreadyFriends) return res.status(409).json({ error: 'already_friends' });

  try {
    db.prepare('INSERT INTO friend_requests (id, from_user_id, to_user_id, sent_at) VALUES (?, ?, ?, ?)')
      .run(genId('fr'), req.userId, toUserId, Date.now());
  } catch (e) {
    return res.status(409).json({ error: 'already_pending' });
  }
  res.json({ ok: true });
});

router.get('/me/friend-requests/incoming', requireAuth, (req, res) => {
  const rows = db.prepare(`
    SELECT fr.id, fr.sent_at, u.* FROM friend_requests fr
    JOIN users u ON u.id = fr.from_user_id
    WHERE fr.to_user_id = ? ORDER BY fr.sent_at DESC
  `).all(req.userId);
  res.json({
    requests: rows.map(r => ({ id: r.id, sentAt: r.sent_at, fromUser: publicUser(r) }))
  });
});

router.post('/me/friend-requests/:reqId/accept', requireAuth, (req, res) => {
  const fr = db.prepare('SELECT * FROM friend_requests WHERE id = ? AND to_user_id = ?').get(req.params.reqId, req.userId);
  if (!fr) return res.status(404).json({ error: 'not_found' });

  const now = Date.now();
  db.prepare('INSERT OR IGNORE INTO friends (user_id, friend_id, since) VALUES (?, ?, ?)').run(req.userId, fr.from_user_id, now);
  db.prepare('INSERT OR IGNORE INTO friends (user_id, friend_id, since) VALUES (?, ?, ?)').run(fr.from_user_id, req.userId, now);
  db.prepare('DELETE FROM friend_requests WHERE id = ?').run(fr.id);
  res.json({ ok: true });
});

router.post('/me/friend-requests/:reqId/decline', requireAuth, (req, res) => {
  db.prepare('DELETE FROM friend_requests WHERE id = ? AND to_user_id = ?').run(req.params.reqId, req.userId);
  res.json({ ok: true });
});

module.exports = router;
