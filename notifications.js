const express = require('express');
const db = require('./db');
const { requireAuth } = require('./utils');

const router = express.Router();

router.get('/', requireAuth, (req, res) => {
  const rows = db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC').all(req.userId);
  res.json({ notifications: rows.map(r => ({ id: r.id, text: r.text, createdAt: r.created_at })) });
});

module.exports = router;
