const router = require('express').Router();
const db = require('../db');
const { auth } = require('../auth');
const { wrap, HttpError, str, requireBoard, log, emit, notify, cardDeleteStmts } = require('../helpers');

const THEMES = ['ocean', 'sunset', 'forest', 'grape', 'rose', 'midnight', 'mint', 'amber'];
const DEFAULT_LABELS = [['Bug', '#ef4444'], ['Feature', '#22c55e'], ['Design', '#a855f7'], ['Urgent', '#f97316'], ['Docs', '#3b82f6'], ['Research', '#eab308']];
const DEFAULT_LISTS = ['To Do', 'In Progress', 'Review', 'Done'];

router.use(auth);

// ---------- Dashboard: boards + my tasks + stats ----------
router.get('/dashboard', wrap(async (req, res) => {
  const me = req.user.id;
  const boards = await db.all(
    `SELECT b.id, b.title, b.description, b.emoji, b.theme, b.owner_id, m.role,
       (SELECT COUNT(*) FROM cards WHERE board_id=b.id) AS cards,
       (SELECT COUNT(*) FROM cards WHERE board_id=b.id AND completed=1) AS done
     FROM boards b JOIN board_members m ON m.board_id=b.id AND m.user_id=? ORDER BY b.id DESC`, [me]);
  if (boards.length) {
    const ids = boards.map((b) => b.id);
    const mem = await db.all(
      `SELECT bm.board_id, u.id, u.display_name, u.color FROM board_members bm JOIN users u ON u.id=bm.user_id
       WHERE bm.board_id IN (${ids.map(() => '?').join(',')}) ORDER BY u.id`, ids);
    for (const b of boards) b.members = mem.filter((x) => x.board_id === b.id);
  }
  const tasks = await db.all(
    `SELECT c.id, c.title, c.priority, c.due_date, c.completed, c.board_id, b.title AS board_title, b.emoji, l.title AS list_title
     FROM cards c JOIN card_assignees ca ON ca.card_id=c.id AND ca.user_id=?
     JOIN boards b ON b.id=c.board_id JOIN lists l ON l.id=c.list_id
     WHERE c.completed=0 ORDER BY c.due_date IS NULL, c.due_date, c.id DESC LIMIT 40`, [me]);
  const today = new Date().toISOString().slice(0, 10);
  const doneCount = (await db.get(
    'SELECT COUNT(*) n FROM cards c JOIN card_assignees ca ON ca.card_id=c.id AND ca.user_id=? WHERE c.completed=1', [me])).n;
  res.json({
    boards, tasks,
    stats: { boards: boards.length, open: tasks.length, overdue: tasks.filter((t) => t.due_date && t.due_date < today).length, completed: doneCount },
  });
}));

// ---------- Create board ----------
router.post('/boards', wrap(async (req, res) => {
  const title = str(req.body.title, 60);
  if (!title) throw new HttpError(400, 'Board title is required');
  const theme = THEMES.includes(req.body.theme) ? req.body.theme : 'ocean';
  const emoji = str(req.body.emoji, 8) || '🚀';
  const b = await db.run('INSERT INTO boards (owner_id, title, description, emoji, theme) VALUES (?,?,?,?,?)',
    [req.user.id, title, str(req.body.description, 200), emoji, theme]);
  await db.batch([
    ['INSERT INTO board_members (board_id, user_id, role) VALUES (?,?,?)', [b.id, req.user.id, 'owner']],
    ...DEFAULT_LISTS.map((t, i) => ['INSERT INTO lists (board_id, title, position) VALUES (?,?,?)', [b.id, t, i]]),
    ...DEFAULT_LABELS.map(([n, c]) => ['INSERT INTO labels (board_id, name, color) VALUES (?,?,?)', [b.id, n, c]]),
  ]);
  await log(b.id, null, req.user.id, 'created this board');
  res.status(201).json({ id: b.id });
}));

// ---------- Board snapshot (everything the board page needs) ----------
router.get('/boards/:id', wrap(async (req, res) => {
  const id = Number(req.params.id);
  const role = await requireBoard(id, req.user.id);
  const board = await db.get('SELECT * FROM boards WHERE id=?', [id]);
  const [members, labels, lists, cards, assignees, cardLabels, activity, last] = await Promise.all([
    db.all(`SELECT u.id, u.username, u.display_name, u.color, bm.role FROM board_members bm JOIN users u ON u.id=bm.user_id WHERE bm.board_id=? ORDER BY u.id`, [id]),
    db.all('SELECT id, name, color FROM labels WHERE board_id=? ORDER BY id', [id]),
    db.all('SELECT id, title, position FROM lists WHERE board_id=? ORDER BY position, id', [id]),
    db.all(`SELECT c.id, c.list_id, c.title, c.description, c.position, c.priority, c.due_date, c.completed, c.created_by,
        (SELECT COUNT(*) FROM comments WHERE card_id=c.id) AS comment_count,
        (SELECT COUNT(*) FROM checklist_items WHERE card_id=c.id) AS check_total,
        (SELECT COUNT(*) FROM checklist_items WHERE card_id=c.id AND done=1) AS check_done
      FROM cards c WHERE c.board_id=? ORDER BY c.list_id, c.position, c.id`, [id]),
    db.all('SELECT ca.card_id, ca.user_id FROM card_assignees ca JOIN cards c ON c.id=ca.card_id WHERE c.board_id=?', [id]),
    db.all('SELECT cl.card_id, cl.label_id FROM card_labels cl JOIN cards c ON c.id=cl.card_id WHERE c.board_id=?', [id]),
    db.all(`SELECT a.id, a.card_id, a.text, a.created_at, u.display_name, u.color FROM activity a JOIN users u ON u.id=a.user_id
            WHERE a.board_id=? ORDER BY a.id DESC LIMIT 40`, [id]),
    db.get('SELECT IFNULL(MAX(id),0) AS m FROM events WHERE board_id=?', [id]),
  ]);
  for (const c of cards) {
    c.assignees = assignees.filter((a) => a.card_id === c.id).map((a) => a.user_id);
    c.labels = cardLabels.filter((l) => l.card_id === c.id).map((l) => l.label_id);
  }
  res.json({ board, role, members, labels, lists, cards, activity, last_event_id: last.m });
}));

router.put('/boards/:id', wrap(async (req, res) => {
  const id = Number(req.params.id);
  if ((await requireBoard(id, req.user.id)) !== 'owner') throw new HttpError(403, 'Only the board owner can do this');
  const b = await db.get('SELECT * FROM boards WHERE id=?', [id]);
  const title = str(req.body.title ?? b.title, 60) || b.title;
  const theme = THEMES.includes(req.body.theme) ? req.body.theme : b.theme;
  await db.run('UPDATE boards SET title=?, description=?, emoji=?, theme=? WHERE id=?',
    [title, str(req.body.description ?? b.description, 200), str(req.body.emoji ?? b.emoji, 8) || b.emoji, theme, id]);
  await emit(id, 'board', req.user.id);
  res.json({ ok: true });
}));

router.delete('/boards/:id', wrap(async (req, res) => {
  const id = Number(req.params.id);
  if ((await requireBoard(id, req.user.id)) !== 'owner') throw new HttpError(403, 'Only the board owner can delete it');
  await db.batch([
    ...cardDeleteStmts('board_id=?', [id]),
    ['DELETE FROM lists WHERE board_id=?', [id]],
    ['DELETE FROM labels WHERE board_id=?', [id]],
    ['DELETE FROM board_members WHERE board_id=?', [id]],
    ['DELETE FROM notifications WHERE board_id=?', [id]],
    ['DELETE FROM activity WHERE board_id=?', [id]],
    ['DELETE FROM events WHERE board_id=?', [id]],
    ['DELETE FROM boards WHERE id=?', [id]],
  ]);
  res.json({ ok: true });
}));

// ---------- Members ----------
router.post('/boards/:id/members', wrap(async (req, res) => {
  const id = Number(req.params.id);
  await requireBoard(id, req.user.id);
  const ident = str(req.body.identifier, 100).replace(/^@/, '');
  const user = await db.get('SELECT id, display_name FROM users WHERE username=? OR email=?', [ident, ident]);
  if (!user) throw new HttpError(404, 'No user found with that username or email');
  if (await db.get('SELECT 1 x FROM board_members WHERE board_id=? AND user_id=?', [id, user.id]))
    throw new HttpError(409, `${user.display_name} is already on this board`);
  await db.run("INSERT INTO board_members (board_id, user_id, role) VALUES (?,?,'member')", [id, user.id]);
  const board = await db.get('SELECT title FROM boards WHERE id=?', [id]);
  await log(id, null, req.user.id, `added ${user.display_name} to the board`);
  await notify(user.id, req.user.id, 'invite', id, null, `added you to the board “${board.title}”`);
  await emit(id, 'members', req.user.id);
  res.status(201).json({ ok: true });
}));

router.delete('/boards/:id/members/:userId', wrap(async (req, res) => {
  const id = Number(req.params.id);
  const target = Number(req.params.userId);
  const role = await requireBoard(id, req.user.id);
  if (target !== req.user.id && role !== 'owner') throw new HttpError(403, 'Only the owner can remove members');
  const t = await db.get('SELECT role FROM board_members WHERE board_id=? AND user_id=?', [id, target]);
  if (!t) throw new HttpError(404, 'Member not found');
  if (t.role === 'owner') throw new HttpError(400, 'The board owner cannot be removed');
  await db.batch([
    ['DELETE FROM card_assignees WHERE user_id=? AND card_id IN (SELECT id FROM cards WHERE board_id=?)', [target, id]],
    ['DELETE FROM board_members WHERE board_id=? AND user_id=?', [id, target]],
  ]);
  await emit(id, 'members', req.user.id);
  res.json({ ok: true });
}));

// ---------- Polling endpoint (used when WebSockets are unavailable, e.g. on Vercel) ----------
router.get('/boards/:id/events', wrap(async (req, res) => {
  const id = Number(req.params.id);
  await requireBoard(id, req.user.id);
  const rows = await db.all('SELECT id, type, actor_id, payload FROM events WHERE board_id=? AND id>? ORDER BY id LIMIT 100',
    [id, Number(req.query.after) || 0]);
  res.json(rows.map((r) => ({ ...r, payload: JSON.parse(r.payload || '{}') })));
}));

// ---------- Lists ----------
router.post('/boards/:id/lists', wrap(async (req, res) => {
  const id = Number(req.params.id);
  await requireBoard(id, req.user.id);
  const title = str(req.body.title, 60);
  if (!title) throw new HttpError(400, 'List title is required');
  const pos = (await db.get('SELECT IFNULL(MAX(position),-1)+1 AS p FROM lists WHERE board_id=?', [id])).p;
  const r = await db.run('INSERT INTO lists (board_id, title, position) VALUES (?,?,?)', [id, title, pos]);
  await log(id, null, req.user.id, `added list “${title}”`);
  await emit(id, 'lists', req.user.id);
  res.status(201).json({ id: r.id });
}));

router.put('/boards/:id/lists-order', wrap(async (req, res) => {
  const id = Number(req.params.id);
  await requireBoard(id, req.user.id);
  const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).map(Number);
  await db.batch(ids.map((lid, i) => ['UPDATE lists SET position=? WHERE id=? AND board_id=?', [i, lid, id]]));
  await emit(id, 'lists', req.user.id);
  res.json({ ok: true });
}));

async function listCtx(listId, userId) {
  const l = await db.get('SELECT * FROM lists WHERE id=?', [listId]);
  if (!l) throw new HttpError(404, 'List not found');
  await requireBoard(l.board_id, userId);
  return l;
}

router.put('/lists/:id', wrap(async (req, res) => {
  const l = await listCtx(Number(req.params.id), req.user.id);
  const title = str(req.body.title, 60);
  if (!title) throw new HttpError(400, 'List title is required');
  await db.run('UPDATE lists SET title=? WHERE id=?', [title, l.id]);
  await emit(l.board_id, 'lists', req.user.id);
  res.json({ ok: true });
}));

router.delete('/lists/:id', wrap(async (req, res) => {
  const l = await listCtx(Number(req.params.id), req.user.id);
  await db.batch([...cardDeleteStmts('list_id=?', [l.id]), ['DELETE FROM lists WHERE id=?', [l.id]]]);
  await log(l.board_id, null, req.user.id, `deleted list “${l.title}”`);
  await emit(l.board_id, 'lists', req.user.id);
  res.json({ ok: true });
}));

// ---------- Board labels ----------
router.put('/labels/:id', wrap(async (req, res) => {
  const l = await db.get('SELECT * FROM labels WHERE id=?', [Number(req.params.id)]);
  if (!l) throw new HttpError(404, 'Label not found');
  await requireBoard(l.board_id, req.user.id);
  const color = /^#[0-9a-fA-F]{6}$/.test(req.body.color || '') ? req.body.color : l.color;
  await db.run('UPDATE labels SET name=?, color=? WHERE id=?', [str(req.body.name ?? l.name, 20), color, l.id]);
  await emit(l.board_id, 'labels', req.user.id);
  res.json({ ok: true });
}));

module.exports = router;
