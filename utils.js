const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';
const TOKEN_COOKIE = 'gemanga_token';

function genId(prefix) {
  return `${prefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

function signToken(userId) {
  return jwt.sign({ uid: userId }, JWT_SECRET, { expiresIn: '30d' });
}

function requireAuth(req, res, next) {
  const token = req.cookies[TOKEN_COOKIE] ||
    (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ error: 'auth_required' });
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.userId = payload.uid;
    next();
  } catch (e) {
    return res.status(401).json({ error: 'invalid_token' });
  }
}

// Опциональная авторизация: проставляет req.userId если токен валиден,
// но никогда не отклоняет запрос. Для публичных чтений.
function optionalAuth(req, res, next) {
  const token = req.cookies[TOKEN_COOKIE] ||
    (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (token) {
    try {
      const payload = jwt.verify(token, JWT_SECRET);
      req.userId = payload.uid;
    } catch (e) { /* игнорируем невалидный токен для опциональной авторизации */ }
  }
  next();
}

module.exports = { genId, signToken, requireAuth, optionalAuth, TOKEN_COOKIE };
