const router = require('express').Router();
const bcrypt = require('bcryptjs');
const db = require('../db');
const { sign, auth } = require('../auth');
const { wrap, HttpError, str, COLORS } = require('../helpers');

const FIELDS = 'id, username, email, display_name, color, created_at';

router.post('/register', wrap(async (req, res) => {
  const username = str(req.body.username, 20);
  const email = str(req.body.email, 100);
  const password = String(req.body.password || '');
  const display_name = str(req.body.display_name, 40) || username;
  if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) throw new HttpError(400, 'Username must be 3-20 letters, numbers or underscores');
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new HttpError(400, 'Enter a valid email address');
  if (password.length < 6) throw new HttpError(400, 'Password must be at least 6 characters');
  if (await db.get('SELECT 1 x FROM users WHERE username=? OR email=?', [username, email]))
    throw new HttpError(409, 'Username or email is already registered');

  const count = (await db.get('SELECT COUNT(*) n FROM users')).n;
  const r = await db.run('INSERT INTO users (username, email, password_hash, display_name, color) VALUES (?,?,?,?,?)',
    [username, email, bcrypt.hashSync(password, 10), display_name, COLORS[count % COLORS.length]]);
  const user = await db.get(`SELECT ${FIELDS} FROM users WHERE id=?`, [r.id]);
  res.status(201).json({ token: sign(user), user });
}));

router.post('/login', wrap(async (req, res) => {
  const id = str(req.body.identifier, 100);
  const row = await db.get('SELECT * FROM users WHERE username=? OR email=?', [id, id]);
  if (!row || !bcrypt.compareSync(String(req.body.password || ''), row.password_hash))
    throw new HttpError(401, 'Invalid username/email or password');
  const user = await db.get(`SELECT ${FIELDS} FROM users WHERE id=?`, [row.id]);
  res.json({ token: sign(user), user });
}));

router.get('/me', auth, wrap(async (req, res) => {
  const user = await db.get(`SELECT ${FIELDS} FROM users WHERE id=?`, [req.user.id]);
  if (!user) throw new HttpError(401, 'Account no longer exists');
  res.json(user);
}));

router.put('/me', auth, wrap(async (req, res) => {
  const name = str(req.body.display_name, 40);
  const color = /^#[0-9a-fA-F]{6}$/.test(req.body.color || '') ? req.body.color : null;
  if (!name) throw new HttpError(400, 'Display name is required');
  await db.run('UPDATE users SET display_name=?, color=COALESCE(?, color) WHERE id=?', [name, color, req.user.id]);
  res.json(await db.get(`SELECT ${FIELDS} FROM users WHERE id=?`, [req.user.id]));
}));

module.exports = router;
