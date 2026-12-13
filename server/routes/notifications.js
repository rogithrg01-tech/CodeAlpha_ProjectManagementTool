const router = require('express').Router();
const db = require('../db');
const { auth } = require('../auth');
const { wrap, NOTIF_SELECT } = require('../helpers');

router.use(auth);

router.get('/', wrap(async (req, res) => {
  res.json(await db.all(`${NOTIF_SELECT} WHERE n.user_id=? ORDER BY n.id DESC LIMIT 30`, [req.user.id]));
}));
router.get('/unread-count', wrap(async (req, res) => {
  res.json({ count: (await db.get('SELECT COUNT(*) n FROM notifications WHERE user_id=? AND is_read=0', [req.user.id])).n });
}));
router.post('/read-all', wrap(async (req, res) => {
  await db.run('UPDATE notifications SET is_read=1 WHERE user_id=?', [req.user.id]);
  res.json({ ok: true });
}));
router.post('/:id/read', wrap(async (req, res) => {
  await db.run('UPDATE notifications SET is_read=1 WHERE id=? AND user_id=?', [Number(req.params.id), req.user.id]);
  res.json({ ok: true });
}));

module.exports = router;
