const router = require('express').Router();
const db = require('../db');
const { auth } = require('../auth');
const { wrap, HttpError, str, requireBoard, cardCtx, log, emit, notify, cardDeleteStmts } = require('../helpers');

router.use(auth);

// ---------- Create ----------
router.post('/lists/:id/cards', wrap(async (req, res) => {
  const list = await db.get('SELECT * FROM lists WHERE id=?', [Number(req.params.id)]);
  if (!list) throw new HttpError(404, 'List not found');
  await requireBoard(list.board_id, req.user.id);
  const title = str(req.body.title, 120);
  if (!title) throw new HttpError(400, 'Card title is required');
  const pos = (await db.get('SELECT IFNULL(MAX(position),-1)+1 AS p FROM cards WHERE list_id=?', [list.id])).p;
  const r = await db.run('INSERT INTO cards (board_id, list_id, title, position, created_by) VALUES (?,?,?,?,?)',
    [list.board_id, list.id, title, pos, req.user.id]);
  await log(list.board_id, r.id, req.user.id, `created this card in “${list.title}”`);
  await emit(list.board_id, 'card', req.user.id, { card_id: r.id });
  res.status(201).json({ id: r.id });
}));

// ---------- Detail ----------
router.get('/cards/:id', wrap(async (req, res) => {
  const { card } = await cardCtx(Number(req.params.id), req.user.id);
  const [assignees, labels, checklist, comments, activity, list] = await Promise.all([
    db.all('SELECT u.id, u.username, u.display_name, u.color FROM card_assignees ca JOIN users u ON u.id=ca.user_id WHERE ca.card_id=?', [card.id]),
    db.all('SELECT label_id FROM card_labels WHERE card_id=?', [card.id]),
    db.all('SELECT id, text, done FROM checklist_items WHERE card_id=? ORDER BY position, id', [card.id]),
    db.all(`SELECT c.id, c.content, c.created_at, u.id AS user_id, u.display_name, u.username, u.color
            FROM comments c JOIN users u ON u.id=c.user_id WHERE c.card_id=? ORDER BY c.id`, [card.id]),
    db.all(`SELECT a.id, a.text, a.created_at, u.display_name, u.color FROM activity a JOIN users u ON u.id=a.user_id
            WHERE a.card_id=? ORDER BY a.id DESC LIMIT 15`, [card.id]),
    db.get('SELECT title FROM lists WHERE id=?', [card.list_id]),
  ]);
  res.json({ ...card, list_title: list.title, assignees, labels: labels.map((l) => l.label_id), checklist, comments, activity });
}));

// ---------- Update fields ----------
router.put('/cards/:id', wrap(async (req, res) => {
  const { card } = await cardCtx(Number(req.params.id), req.user.id);
  const b = req.body;
  const title = b.title !== undefined ? str(b.title, 120) : card.title;
  if (!title) throw new HttpError(400, 'Title cannot be empty');
  const description = b.description !== undefined ? str(b.description, 2000) : card.description;
  const priority = ['low', 'medium', 'high'].includes(b.priority) ? b.priority : card.priority;
  let due = card.due_date;
  if (b.due_date !== undefined) {
    if (b.due_date && !/^\d{4}-\d{2}-\d{2}$/.test(b.due_date)) throw new HttpError(400, 'Invalid due date');
    due = b.due_date || null;
  }
  const completed = b.completed !== undefined ? (b.completed ? 1 : 0) : card.completed;
  await db.run('UPDATE cards SET title=?, description=?, priority=?, due_date=?, completed=? WHERE id=?',
    [title, description, priority, due, completed, card.id]);

  const who = [];
  if (title !== card.title) who.push(`renamed the card to “${title}”`);
  if (priority !== card.priority) who.push(`set priority to ${priority}`);
  if (due !== card.due_date) who.push(due ? `set the due date to ${due}` : 'removed the due date');
  if (completed !== card.completed) who.push(completed ? 'marked this card complete ✅' : 'reopened this card');
  if (description !== card.description) who.push('updated the description');
  for (const t of who) await log(card.board_id, card.id, req.user.id, t);

  if (completed && !card.completed) {
    const recipients = new Set((await db.all('SELECT user_id FROM card_assignees WHERE card_id=?', [card.id])).map((r) => r.user_id));
    recipients.add(card.created_by);
    for (const uid of recipients) await notify(uid, req.user.id, 'complete', card.board_id, card.id, `completed “${title}”`);
  }
  await emit(card.board_id, 'card', req.user.id, { card_id: card.id });
  res.json({ ok: true });
}));

// ---------- Move (drag & drop) ----------
router.post('/cards/:id/move', wrap(async (req, res) => {
  const { card } = await cardCtx(Number(req.params.id), req.user.id);
  const listId = Number(req.body.list_id);
  const target = await db.get('SELECT * FROM lists WHERE id=? AND board_id=?', [listId, card.board_id]);
  if (!target) throw new HttpError(400, 'Invalid list');
  const ids = (await db.all('SELECT id FROM cards WHERE list_id=? AND id<>? ORDER BY position, id', [listId, card.id])).map((r) => r.id);
  const index = Math.min(Math.max(parseInt(req.body.index, 10) || 0, 0), ids.length);
  ids.splice(index, 0, card.id);
  const stmts = ids.map((id, i) => ['UPDATE cards SET list_id=?, position=? WHERE id=?', [listId, i, id]]);
  if (card.list_id !== listId) {
    const src = (await db.all('SELECT id FROM cards WHERE list_id=? AND id<>? ORDER BY position, id', [card.list_id, card.id])).map((r) => r.id);
    src.forEach((id, i) => stmts.push(['UPDATE cards SET position=? WHERE id=?', [i, id]]));
  }
  await db.batch(stmts);
  if (card.list_id !== listId) {
    const from = await db.get('SELECT title FROM lists WHERE id=?', [card.list_id]);
    await log(card.board_id, card.id, req.user.id, `moved this card from “${from.title}” to “${target.title}”`);
    const assignees = await db.all('SELECT user_id FROM card_assignees WHERE card_id=?', [card.id]);
    for (const a of assignees) await notify(a.user_id, req.user.id, 'move', card.board_id, card.id, `moved “${card.title}” to ${target.title}`);
  }
  await emit(card.board_id, 'card', req.user.id, { card_id: card.id });
  res.json({ ok: true });
}));

router.delete('/cards/:id', wrap(async (req, res) => {
  const { card } = await cardCtx(Number(req.params.id), req.user.id);
  await db.batch(cardDeleteStmts('id=?', [card.id]));
  await log(card.board_id, null, req.user.id, `deleted the card “${card.title}”`);
  await emit(card.board_id, 'card', req.user.id, { card_id: card.id, deleted: true });
  res.json({ ok: true });
}));

// ---------- Assignees & labels ----------
router.put('/cards/:id/assignees', wrap(async (req, res) => {
  const { card } = await cardCtx(Number(req.params.id), req.user.id);
  const want = [...new Set((Array.isArray(req.body.user_ids) ? req.body.user_ids : []).map(Number))];
  const members = new Set((await db.all('SELECT user_id FROM board_members WHERE board_id=?', [card.board_id])).map((m) => m.user_id));
  if (want.some((u) => !members.has(u))) throw new HttpError(400, 'Only board members can be assigned');
  const have = new Set((await db.all('SELECT user_id FROM card_assignees WHERE card_id=?', [card.id])).map((r) => r.user_id));
  const added = want.filter((u) => !have.has(u));
  const removed = [...have].filter((u) => !want.includes(u));
  await db.batch([
    ...added.map((u) => ['INSERT INTO card_assignees (card_id, user_id) VALUES (?,?)', [card.id, u]]),
    ...removed.map((u) => ['DELETE FROM card_assignees WHERE card_id=? AND user_id=?', [card.id, u]]),
  ]);
  for (const u of added) {
    const name = (await db.get('SELECT display_name FROM users WHERE id=?', [u])).display_name;
    await log(card.board_id, card.id, req.user.id, u === req.user.id ? 'assigned themself' : `assigned ${name}`);
    await notify(u, req.user.id, 'assign', card.board_id, card.id, `assigned you to “${card.title}”`);
  }
  await emit(card.board_id, 'card', req.user.id, { card_id: card.id });
  res.json({ ok: true });
}));

router.put('/cards/:id/labels', wrap(async (req, res) => {
  const { card } = await cardCtx(Number(req.params.id), req.user.id);
  const valid = new Set((await db.all('SELECT id FROM labels WHERE board_id=?', [card.board_id])).map((l) => l.id));
  const want = [...new Set((Array.isArray(req.body.label_ids) ? req.body.label_ids : []).map(Number))].filter((l) => valid.has(l));
  await db.batch([
    ['DELETE FROM card_labels WHERE card_id=?', [card.id]],
    ...want.map((l) => ['INSERT INTO card_labels (card_id, label_id) VALUES (?,?)', [card.id, l]]),
  ]);
  await emit(card.board_id, 'card', req.user.id, { card_id: card.id });
  res.json({ ok: true });
}));

// ---------- Checklist ----------
router.post('/cards/:id/checklist', wrap(async (req, res) => {
  const { card } = await cardCtx(Number(req.params.id), req.user.id);
  const text = str(req.body.text, 120);
  if (!text) throw new HttpError(400, 'Checklist item cannot be empty');
  const pos = (await db.get('SELECT IFNULL(MAX(position),-1)+1 AS p FROM checklist_items WHERE card_id=?', [card.id])).p;
  await db.run('INSERT INTO checklist_items (card_id, text, position) VALUES (?,?,?)', [card.id, text, pos]);
  await emit(card.board_id, 'card', req.user.id, { card_id: card.id });
  res.status(201).json({ ok: true });
}));

async function itemCtx(id, userId) {
  const item = await db.get('SELECT * FROM checklist_items WHERE id=?', [id]);
  if (!item) throw new HttpError(404, 'Item not found');
  const { card } = await cardCtx(item.card_id, userId);
  return { item, card };
}
router.put('/checklist/:id', wrap(async (req, res) => {
  const { item, card } = await itemCtx(Number(req.params.id), req.user.id);
  await db.run('UPDATE checklist_items SET done=?, text=? WHERE id=?',
    [req.body.done !== undefined ? (req.body.done ? 1 : 0) : item.done, str(req.body.text ?? item.text, 120) || item.text, item.id]);
  await emit(card.board_id, 'card', req.user.id, { card_id: card.id });
  res.json({ ok: true });
}));
router.delete('/checklist/:id', wrap(async (req, res) => {
  const { item, card } = await itemCtx(Number(req.params.id), req.user.id);
  await db.run('DELETE FROM checklist_items WHERE id=?', [item.id]);
  await emit(card.board_id, 'card', req.user.id, { card_id: card.id });
  res.json({ ok: true });
}));

// ---------- Comments (+ @mentions) ----------
router.post('/cards/:id/comments', wrap(async (req, res) => {
  const { card } = await cardCtx(Number(req.params.id), req.user.id);
  const content = str(req.body.content, 500);
  if (!content) throw new HttpError(400, 'Comment cannot be empty');
  await db.run('INSERT INTO comments (card_id, user_id, content) VALUES (?,?,?)', [card.id, req.user.id, content]);

  const notified = new Map(); // userId -> type
  const mentions = [...content.matchAll(/@(\w{3,20})/g)].map((m) => m[1]);
  for (const name of mentions) {
    const u = await db.get('SELECT u.id FROM users u JOIN board_members bm ON bm.user_id=u.id AND bm.board_id=? WHERE u.username=?', [card.board_id, name]);
    if (u) notified.set(u.id, 'mention');
  }
  const watchers = (await db.all('SELECT user_id FROM card_assignees WHERE card_id=?', [card.id])).map((r) => r.user_id);
  for (const u of [...watchers, card.created_by]) if (!notified.has(u)) notified.set(u, 'comment');
  for (const [uid, type] of notified) {
    await notify(uid, req.user.id, type, card.board_id, card.id,
      type === 'mention' ? `mentioned you in “${card.title}”` : `commented on “${card.title}”`);
  }
  await log(card.board_id, card.id, req.user.id, 'added a comment');
  await emit(card.board_id, 'card', req.user.id, { card_id: card.id });
  res.status(201).json({ ok: true });
}));

router.delete('/comments/:id', wrap(async (req, res) => {
  const c = await db.get('SELECT * FROM comments WHERE id=?', [Number(req.params.id)]);
  if (!c) throw new HttpError(404, 'Comment not found');
  const { card, role } = await cardCtx(c.card_id, req.user.id);
  if (c.user_id !== req.user.id && role !== 'owner') throw new HttpError(403, 'Not allowed');
  await db.run('DELETE FROM comments WHERE id=?', [c.id]);
  await emit(card.board_id, 'card', req.user.id, { card_id: card.id });
  res.json({ ok: true });
}));

module.exports = router;
