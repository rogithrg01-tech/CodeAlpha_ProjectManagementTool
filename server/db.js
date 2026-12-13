require('dotenv').config();
const { createClient } = require('@libsql/client');

// Local: file:local.db   |   Production (Vercel): Turso cloud SQLite
const url = process.env.TURSO_DATABASE_URL || 'file:local.db';
const client = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN || undefined });

const all = async (sql, args = []) => (await client.execute({ sql, args })).rows.map((r) => ({ ...r }));
const get = async (sql, args = []) => (await all(sql, args))[0];
const run = async (sql, args = []) => {
  const r = await client.execute({ sql, args });
  return { id: Number(r.lastInsertRowid ?? 0), changes: r.rowsAffected };
};
const batch = (stmts) => client.batch(stmts.map(([sql, args = []]) => ({ sql, args })), 'write');

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    display_name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#6366f1',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS boards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    description TEXT DEFAULT '',
    emoji TEXT DEFAULT '🚀',
    theme TEXT DEFAULT 'ocean',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS board_members (
    board_id INTEGER NOT NULL, user_id INTEGER NOT NULL, role TEXT NOT NULL DEFAULT 'member',
    PRIMARY KEY (board_id, user_id))`,
  `CREATE TABLE IF NOT EXISTS lists (
    id INTEGER PRIMARY KEY AUTOINCREMENT, board_id INTEGER NOT NULL, title TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS labels (
    id INTEGER PRIMARY KEY AUTOINCREMENT, board_id INTEGER NOT NULL, name TEXT DEFAULT '', color TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS cards (
    id INTEGER PRIMARY KEY AUTOINCREMENT, board_id INTEGER NOT NULL, list_id INTEGER NOT NULL,
    title TEXT NOT NULL, description TEXT DEFAULT '', position INTEGER NOT NULL DEFAULT 0,
    priority TEXT NOT NULL DEFAULT 'medium', due_date TEXT, completed INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS card_assignees (card_id INTEGER NOT NULL, user_id INTEGER NOT NULL, PRIMARY KEY (card_id, user_id))`,
  `CREATE TABLE IF NOT EXISTS card_labels (card_id INTEGER NOT NULL, label_id INTEGER NOT NULL, PRIMARY KEY (card_id, label_id))`,
  `CREATE TABLE IF NOT EXISTS checklist_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT, card_id INTEGER NOT NULL, text TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT, card_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
    content TEXT NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT, board_id INTEGER NOT NULL, card_id INTEGER, user_id INTEGER NOT NULL,
    text TEXT NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, actor_id INTEGER NOT NULL,
    type TEXT NOT NULL, board_id INTEGER, card_id INTEGER, text TEXT NOT NULL,
    is_read INTEGER NOT NULL DEFAULT 0, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`,
  // Event log: lets clients that cannot hold a WebSocket (Vercel) catch up by polling.
  `CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, board_id INTEGER NOT NULL, type TEXT NOT NULL,
    actor_id INTEGER NOT NULL, payload TEXT DEFAULT '{}', created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`,
  'CREATE INDEX IF NOT EXISTS idx_cards_list ON cards(list_id, position)',
  'CREATE INDEX IF NOT EXISTS idx_cards_board ON cards(board_id)',
  'CREATE INDEX IF NOT EXISTS idx_comments_card ON comments(card_id)',
  'CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, id DESC)',
  'CREATE INDEX IF NOT EXISTS idx_events_board ON events(board_id, id)',
  'CREATE INDEX IF NOT EXISTS idx_members_user ON board_members(user_id)',
];

let readyPromise;
function ready() {
  if (process.env.VERCEL && url.startsWith('file:')) {
    const e = new Error('Database not configured. Add TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in Vercel → Project Settings → Environment Variables.');
    e.status = 500;
    return Promise.reject(e);
  }
  if (!readyPromise) {
    readyPromise = client.batch(SCHEMA.map((sql) => ({ sql, args: [] })), 'write').catch((e) => { readyPromise = null; throw e; });
  }
  return readyPromise;
}

module.exports = { client, all, get, run, batch, ready };
