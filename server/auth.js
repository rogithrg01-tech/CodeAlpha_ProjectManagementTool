const jwt = require('jsonwebtoken');
const SECRET = process.env.JWT_SECRET || 'dev_secret_change_me';

const sign = (u) => jwt.sign({ id: u.id, username: u.username }, SECRET, { expiresIn: '7d' });
const verify = (t) => { try { return jwt.verify(t, SECRET); } catch { return null; } };

function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const p = h.startsWith('Bearer ') ? verify(h.slice(7)) : null;
  if (!p) return res.status(401).json({ error: 'Please log in' });
  req.user = { id: p.id, username: p.username };
  next();
}

module.exports = { sign, verify, auth };
