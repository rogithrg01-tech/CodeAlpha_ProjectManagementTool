/* =========================================================
   core.js — helpers, API client, modal/toast utilities,
   and the real-time client (WebSocket with polling fallback)
   ========================================================= */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const state = { me: null, unread: 0 };
const THEMES = ['ocean', 'sunset', 'forest', 'grape', 'rose', 'midnight', 'mint', 'amber'];
const EMOJIS = ['🚀', '📋', '💡', '🎯', '🛠️', '🎨', '📣', '🧪', '📚', '🌱', '🔥', '⭐'];
const USER_COLORS = ['#6366f1', '#ec4899', '#f59e0b', '#10b981', '#06b6d4', '#8b5cf6', '#ef4444', '#14b8a6'];
const LABEL_COLORS = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#3b82f6', '#a855f7', '#ec4899'];

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const withMentions = (t) => esc(t).replace(/@(\w{3,20})/g, '<span class="mention">@$1</span>');

function timeAgo(s) {
  const d = new Date(s.replace(' ', 'T') + 'Z');
  const sec = Math.max(0, Math.floor((Date.now() - d) / 1000));
  if (sec < 60) return 'just now';
  if (sec < 3600) return Math.floor(sec / 60) + 'm ago';
  if (sec < 86400) return Math.floor(sec / 3600) + 'h ago';
  if (sec < 604800) return Math.floor(sec / 86400) + 'd ago';
  return d.toLocaleDateString();
}

const todayStr = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const fmtDate = (d) => new Date(d + 'T00:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

function dueInfo(due, completed) {
  if (!due) return null;
  const t = todayStr();
  const tomorrow = new Date(Date.now() + 86400000 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  if (completed) return { cls: 'done', label: fmtDate(due) };
  if (due < t) return { cls: 'late', label: 'Overdue · ' + fmtDate(due) };
  if (due === t) return { cls: 'today', label: 'Due today' };
  if (due === tomorrow) return { cls: 'soon', label: 'Tomorrow' };
  return { cls: '', label: fmtDate(due) };
}

function initials(name) {
  const p = String(name || '?').trim().split(/\s+/);
  return (p[0][0] + (p[1] ? p[1][0] : '')).toUpperCase();
}
const avatar = (u, size = '') =>
  `<span class="av ${size}" style="background:${esc(u.color || '#6366f1')}" title="${esc(u.display_name || u.username)}">${esc(initials(u.display_name || u.username))}</span>`;

/* ---------- Toasts ---------- */
function toast(msg, type = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.textContent = msg;
  $('#toasts').append(el);
  setTimeout(() => el.classList.add('out'), 3200);
  setTimeout(() => el.remove(), 3600);
}

/* ---------- Modals ---------- */
let modalClose = null;
function openModal(html, { wide = false, onClose } = {}) {
  closeModal();
  const root = $('#modal-root');
  root.innerHTML = `<div class="backdrop"><div class="modal ${wide ? 'wide' : ''}" role="dialog">
    <button class="modal-x" aria-label="Close">✕</button>${html}</div></div>`;
  const back = $('.backdrop', root);
  const close = () => { root.innerHTML = ''; modalClose = null; document.body.classList.remove('no-scroll'); onClose && onClose(); };
  modalClose = close;
  document.body.classList.add('no-scroll');
  $('.modal-x', root).onclick = close;
  back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  return $('.modal', root);
}
function closeModal() { if (modalClose) modalClose(); }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

function confirmDialog(message, okLabel = 'Delete') {
  return new Promise((resolve) => {
    let done = false;
    const m = openModal(`<h3>${esc(message)}</h3><p class="muted">This action cannot be undone.</p>
      <div class="row end"><button class="btn ghost" data-r="0">Cancel</button><button class="btn danger" data-r="1">${esc(okLabel)}</button></div>`,
      { onClose: () => !done && resolve(false) });
    $$('[data-r]', m).forEach((b) => (b.onclick = () => { done = true; closeModal(); resolve(b.dataset.r === '1'); }));
  });
}

function promptDialog(title, value = '', okLabel = 'Save') {
  return new Promise((resolve) => {
    let done = false;
    const m = openModal(`<h3>${esc(title)}</h3><form><input class="input" maxlength="60" value="${esc(value)}" />
      <div class="row end"><button type="button" class="btn ghost" data-r="0">Cancel</button><button class="btn primary">${esc(okLabel)}</button></div></form>`,
      { onClose: () => !done && resolve(null) });
    const input = $('input', m);
    input.focus(); input.select();
    $('[data-r="0"]', m).onclick = () => closeModal();
    $('form', m).onsubmit = (e) => { e.preventDefault(); done = true; const v = input.value.trim(); closeModal(); resolve(v || null); };
  });
}

function celebrate(opts = {}) {
  if (typeof confetti !== 'function') return;
  confetti({ particleCount: 110, spread: 75, origin: { y: 0.65 }, ...opts });
}

/* ---------- API ---------- */
async function api(path, { method = 'GET', body } = {}) {
  const headers = {};
  const token = localStorage.getItem('token');
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch('/api' + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token) { localStorage.removeItem('token'); state.me = null; RT.close(); location.hash = '#/login'; }
    const err = new Error(data.error || 'Request failed');
    err.status = res.status;
    throw err;
  }
  return data;
}

/* =========================================================
   Real-time client
   - mode "ws":      WebSocket push (local / any Node host)
   - mode "polling": polls /events every 3 s (Vercel serverless)
   ========================================================= */
const RT = {
  mode: 'polling', ws: null, open: false, retry: 0, board: null, last: 0,
  pollTimer: null, notifTimer: null, closed: false,
  onEvent() {}, onPresence() {}, onNotif() {}, onStatus() {}, onUnreadPoll() {},

  async init() {
    this.closed = false;
    try { this.mode = (await (await fetch('/api/config')).json()).realtime; } catch { this.mode = 'polling'; }
    if (this.mode === 'ws') { this.onStatus('connecting'); this.connect(); }
    else { this.onStatus('polling'); clearInterval(this.notifTimer); this.notifTimer = setInterval(() => this.onUnreadPoll(), 8000); }
  },

  connect() {
    const token = localStorage.getItem('token');
    if (!token || this.closed) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = (this.ws = new WebSocket(`${proto}://${location.host}/ws?token=${encodeURIComponent(token)}`));
    ws.onopen = () => {
      this.open = true; this.retry = 0; this.onStatus('live');
      if (this.board) { ws.send(JSON.stringify({ type: 'join', boardId: this.board })); this.poll(); } // catch up on anything missed
    };
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.type === 'event' && m.boardId === this.board) { this.last = Math.max(this.last, m.event.id); this.onEvent(m.event); }
      else if (m.type === 'presence' && m.boardId === this.board) this.onPresence(m.users);
      else if (m.type === 'notification') this.onNotif(m.notification);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return; // an old socket from a previous session
      this.open = false;
      if (this.closed) return;
      this.onStatus('offline');
      setTimeout(() => this.connect(), Math.min(1000 * 2 ** this.retry++, 15000));
    };
  },

  joinBoard(id, lastEventId) {
    this.board = id; this.last = lastEventId;
    if (this.mode === 'ws') { if (this.open) this.ws.send(JSON.stringify({ type: 'join', boardId: id })); }
    else { clearInterval(this.pollTimer); this.pollTimer = setInterval(() => this.poll(), 3000); }
  },

  leaveBoard() {
    if (this.mode === 'ws' && this.open && this.board) this.ws.send(JSON.stringify({ type: 'leave', boardId: this.board }));
    this.board = null; clearInterval(this.pollTimer); this.onPresence([]);
  },

  async poll() {
    if (!this.board) return;
    const id = this.board;
    try {
      const evs = await api(`/boards/${id}/events?after=${this.last}`);
      if (id !== this.board) return;
      for (const ev of evs) { this.last = Math.max(this.last, ev.id); this.onEvent(ev); }
    } catch {}
  },

  close() {
    this.closed = true; this.board = null;
    clearInterval(this.pollTimer); clearInterval(this.notifTimer);
    if (this.ws) { try { this.ws.close(); } catch {} }
    this.ws = null; this.open = false;
  },
};
