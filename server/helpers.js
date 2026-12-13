const db = require('./db');
const realtime = require('./realtime');

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const str = (v, max) => String(v ?? '').trim().slice(0, max);
const COLORS = ['#6366f1', '#ec4899', '#f59e0b', '#10b981', '#06b6d4', '#8b5cf6', '#ef4444', '#14b8a6'];

async function requireBoard(boardId, userId) {
  const m = await db.get('SELECT role FROM board_members WHERE board_id=? AND user_id=?', [boardId, userId]);
  if (!m) throw new HttpError(404, 'Board not found');
  return m.role;
}
async function cardCtx(cardId, userId) {
  const c = await db.get('SELECT * FROM cards WHERE id=?', [cardId]);
  if (!c) throw new HttpError(404, 'Card not found');
  const role = await requireBoard(c.board_id, userId);
  return { card: c, role };
}

const log = (boardId, cardId, userId, text) =>
  db.run('INSERT INTO activity (board_id, card_id, user_id, text) VALUES (?,?,?,?)', [boardId, cardId, userId, text]);

// Stores an event (for polling clients) and pushes it over WebSocket (when available)
async function emit(boardId, type, actorId, payload = {}) {
  const r = await db.run('INSERT INTO events (board_id, type, actor_id, payload) VALUES (?,?,?,?)', [boardId, type, actorId, JSON.stringify(payload)]);
  realtime.broadcast(boardId, { type: 'event', boardId, event: { id: r.id, type, actor_id: actorId, payload } });
  if (Math.random() < 0.02) db.run("DELETE FROM events WHERE created_at < datetime('now','-1 day')").catch(() => {});
}

const NOTIF_SELECT = `SELECT n.id, n.type, n.board_id, n.card_id, n.text, n.is_read, n.created_at,
  u.display_name AS actor_name, u.color AS actor_color, b.title AS board_title
  FROM notifications n JOIN users u ON u.id=n.actor_id LEFT JOIN boards b ON b.id=n.board_id`;

async function notify(userId, actorId, type, boardId, cardId, text) {
  if (userId === actorId) return;
  const r = await db.run('INSERT INTO notifications (user_id, actor_id, type, board_id, card_id, text) VALUES (?,?,?,?,?,?)',
    [userId, actorId, type, boardId, cardId, text]);
  const n = await db.get(`${NOTIF_SELECT} WHERE n.id=?`, [r.id]);
  realtime.toUser(userId, { type: 'notification', notification: n });
}

// Statements that delete cards (and everything attached to them) selected by a sub-query
function cardDeleteStmts(whereSql, args) {
  const sub = `SELECT id FROM cards WHERE ${whereSql}`;
  return [
    [`DELETE FROM comments WHERE card_id IN (${sub})`, args],
    [`DELETE FROM checklist_items WHERE card_id IN (${sub})`, args],
    [`DELETE FROM card_labels WHERE card_id IN (${sub})`, args],
    [`DELETE FROM card_assignees WHERE card_id IN (${sub})`, args],
    [`DELETE FROM notifications WHERE card_id IN (${sub})`, args],
    [`DELETE FROM activity WHERE card_id IN (${sub})`, args],
    [`DELETE FROM cards WHERE ${whereSql}`, args],
  ];
}

module.exports = { HttpError, wrap, str, COLORS, requireBoard, cardCtx, log, emit, notify, cardDeleteStmts, NOTIF_SELECT };
