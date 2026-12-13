// WebSocket hub. Only active when running server.js (local / any Node host).
// On Vercel (serverless) it is never attached, and clients automatically fall back to polling /events.
const { WebSocketServer } = require('ws');
const { verify } = require('./auth');
const db = require('./db');

let wss = null;
const clients = new Set(); // { ws, userId, boards:Set }

const send = (ws, msg) => { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); };

function presence(boardId) {
  const users = new Set();
  for (const c of clients) if (c.boards.has(boardId)) users.add(c.userId);
  const msg = { type: 'presence', boardId, users: [...users] };
  for (const c of clients) if (c.boards.has(boardId)) send(c.ws, msg);
}

function attach(server) {
  wss = new WebSocketServer({ server, path: '/ws' });
  wss.on('connection', (ws, req) => {
    const token = new URL(req.url, 'http://x').searchParams.get('token');
    const payload = verify(token);
    if (!payload) return ws.close(4401, 'unauthorized');
    const c = { ws, userId: payload.id, boards: new Set() };
    clients.add(c);
    ws.isAlive = true;
    ws.on('pong', () => (ws.isAlive = true));

    ws.on('message', async (raw) => {
      let m; try { m = JSON.parse(raw); } catch { return; }
      const boardId = Number(m.boardId);
      if (m.type === 'join') {
        const ok = await db.get('SELECT 1 x FROM board_members WHERE board_id=? AND user_id=?', [boardId, c.userId]);
        if (!ok) return;
        c.boards.add(boardId);
        presence(boardId);
      } else if (m.type === 'leave') {
        c.boards.delete(boardId);
        presence(boardId);
      }
    });
    ws.on('close', () => {
      clients.delete(c);
      for (const b of c.boards) presence(b);
    });
  });

  // Heartbeat: drop dead connections
  setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) { ws.terminate(); continue; }
      ws.isAlive = false;
      ws.ping();
    }
  }, 30000).unref();
}

const broadcast = (boardId, msg) => { for (const c of clients) if (c.boards.has(boardId)) send(c.ws, msg); };
const toUser = (userId, msg) => { for (const c of clients) if (c.userId === userId) send(c.ws, msg); };

module.exports = { attach, broadcast, toUser, enabled: () => !!wss };
