/* =========================================================
   app.js — Taskly single-page app
   Pages: login/register, dashboard, board (lists + cards),
   card modal, members, settings, notifications
   ========================================================= */
const appEl = $('#app');
const navEl = $('#nav');

/* ---------- Theme ---------- */
const applyTheme = (t) => { document.documentElement.dataset.theme = t; localStorage.setItem('theme', t); };
applyTheme(localStorage.getItem('theme') || 'light');

/* ---------- Session ---------- */
async function startSession() {
  renderNav();
  await RT.init();
  try { state.unread = (await api('/notifications/unread-count')).count; updateBadge(); } catch {}
}
function logout() {
  localStorage.removeItem('token');
  RT.close(); state.me = null; state.unread = 0; B = null;
  renderNav();
  location.hash = '#/login';
}

/* ---------- Navbar & dropdowns ---------- */
function renderNav() {
  if (!state.me) { navEl.innerHTML = ''; return; }
  navEl.innerHTML = `
  <div class="nav"><div class="nav-in">
    <a class="logo" href="#/"><i>✓</i>Taskly</a>
    <div class="spacer"></div>
    <div class="menu bell">
      <button class="icon-btn" id="bell-btn" title="Notifications">🔔</button><span class="badge hidden" id="badge"></span>
      <div class="dropdown hidden" id="notif-dd"></div>
    </div>
    <button class="icon-btn" id="theme-btn" title="Toggle dark mode">🌓</button>
    <div class="menu">
      <button class="icon-btn" id="user-btn" title="Account">${avatar(state.me)}</button>
      <div class="dropdown sm hidden" id="user-dd">
        <div style="padding:8px 10px"><b>${esc(state.me.display_name)}</b><div class="muted">@${esc(state.me.username)}</div></div>
        <button class="dd-btn" id="profile-btn">✏️ Edit profile</button>
        <button class="dd-btn" id="logout-btn">🚪 Log out</button>
      </div>
    </div>
  </div></div>`;
  $('#bell-btn').onclick = (e) => { e.stopPropagation(); toggleMenu('notif-dd'); };
  $('#user-btn').onclick = (e) => { e.stopPropagation(); toggleMenu('user-dd'); };
  $('#theme-btn').onclick = () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  $('#logout-btn').onclick = logout;
  $('#profile-btn').onclick = () => { toggleMenu(); profileModal(); };
  $('#notif-dd').onclick = (e) => e.stopPropagation();
  updateBadge();
}
document.addEventListener('click', () => toggleMenu());

function toggleMenu(id) {
  for (const dd of ['notif-dd', 'user-dd']) {
    const el = $('#' + dd);
    if (!el) continue;
    const show = dd === id && el.classList.contains('hidden');
    el.classList.toggle('hidden', !show);
    if (show && dd === 'notif-dd') loadNotifs();
  }
}
function updateBadge() {
  const b = $('#badge'); if (!b) return;
  b.textContent = state.unread > 99 ? '99+' : state.unread;
  b.classList.toggle('hidden', !state.unread);
}

const NOTIF_ICON = { assign: '📌', comment: '💬', mention: '＠', invite: '👋', complete: '✅', move: '↔️' };
function notifHTML(n) {
  return `<div class="dd-item ${n.is_read ? '' : 'unread'}" data-nid="${n.id}" data-board="${n.board_id || ''}" data-card="${n.card_id || ''}">
    <span class="av" style="background:${esc(n.actor_color)}">${esc(initials(n.actor_name))}</span>
    <div><div><b>${esc(n.actor_name)}</b> ${esc(n.text)} ${NOTIF_ICON[n.type] || ''}</div>
    <div class="muted">${esc(n.board_title || '')} · ${timeAgo(n.created_at)}</div></div></div>`;
}
async function loadNotifs() {
  const dd = $('#notif-dd');
  dd.innerHTML = '<div class="dd-head">Notifications</div><div class="empty">Loading…</div>';
  try {
    const list = await api('/notifications');
    dd.innerHTML = `<div class="dd-head">Notifications <button class="btn ghost sm" id="read-all">Mark all read</button></div>` +
      (list.length ? list.map(notifHTML).join('') : '<div class="empty">🎉 You’re all caught up</div>');
    const ra = $('#read-all');
    if (ra) ra.onclick = async () => { await api('/notifications/read-all', { method: 'POST' }); state.unread = 0; updateBadge(); loadNotifs(); };
    $$('.dd-item', dd).forEach((el) => (el.onclick = async () => {
      if (el.classList.contains('unread')) { api(`/notifications/${el.dataset.nid}/read`, { method: 'POST' }); state.unread = Math.max(0, state.unread - 1); updateBadge(); }
      toggleMenu();
      gotoTarget(Number(el.dataset.board), Number(el.dataset.card));
    }));
  } catch (e) { dd.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}
function gotoTarget(boardId, cardId) {
  if (!boardId) return;
  if (B && B.board.id === boardId) { if (cardId) openCard(cardId); return; }
  location.hash = `#/board/${boardId}` + (cardId ? `?card=${cardId}` : '');
}

RT.onNotif = (n) => {
  state.unread++; updateBadge();
  toast(`🔔 ${n.actor_name} ${n.text}`);
  const dd = $('#notif-dd'); if (dd && !dd.classList.contains('hidden')) loadNotifs();
  // Invited to a board while looking at the dashboard? Refresh it so the new board appears.
  if (n.type === 'invite' && !B && (location.hash || '#/') === '#/') dashboardPage().catch(() => {});
};
RT.onUnreadPoll = async () => {
  try {
    const { count } = await api('/notifications/unread-count');
    if (count > state.unread) {
      toast('🔔 You have new notifications');
      if (!B && (location.hash || '#/') === '#/') dashboardPage().catch(() => {});
    }
    state.unread = count; updateBadge();
  } catch {}
};
RT.onStatus = (s) => { rtStatus = s; updateLive(); };

/* ---------- Profile ---------- */
function profileModal() {
  let color = state.me.color;
  const m = openModal(`<h3>Edit profile</h3>
    <div class="row" style="margin-bottom:14px"><span id="pf-av"></span></div>
    <div class="field"><label>Display name</label><input id="pf-name" maxlength="40" value="${esc(state.me.display_name)}"></div>
    <div class="field"><label>Avatar color</label><div class="picker" id="pf-colors">${USER_COLORS.map((c) => `<button data-c="${c}" style="background:${c}" class="${c === color ? 'on' : ''}"></button>`).join('')}</div></div>
    <div class="row end"><button class="btn primary" id="pf-save">Save</button></div>`);
  const paint = () => ($('#pf-av', m).innerHTML = avatar({ ...state.me, color, display_name: $('#pf-name', m).value || state.me.display_name }, 'xl'));
  paint();
  $('#pf-name', m).oninput = paint;
  $$('#pf-colors button', m).forEach((b) => (b.onclick = () => { color = b.dataset.c; $$('#pf-colors button', m).forEach((x) => x.classList.toggle('on', x === b)); paint(); }));
  $('#pf-save', m).onclick = async () => {
    try {
      state.me = { ...state.me, ...(await api('/auth/me', { method: 'PUT', body: { display_name: $('#pf-name', m).value, color } })) };
      closeModal(); renderNav(); toast('Profile updated', 'ok'); if (B) loadBoard();
    } catch (e) { toast(e.message, 'error'); }
  };
}

/* ---------- Auth pages ---------- */
function authPage(mode) {
  const reg = mode === 'register';
  appEl.innerHTML = `
  <div class="auth">
    <div class="auth-hero">
      <div class="logo" style="color:#fff"><i style="background:rgba(255,255,255,.25)">✓</i>Taskly</div>
      <h1>Plan together.<br>Ship faster.</h1>
      <p>Boards, lists and task cards with live updates — see your team’s changes the moment they happen.</p>
      <ul>
        <li><span>🗂</span> Kanban boards with drag &amp; drop</li>
        <li><span>⚡</span> Real-time collaboration &amp; notifications</li>
        <li><span>💬</span> Comments, @mentions &amp; checklists</li>
      </ul>
      <div class="float-card"><b>Design login page</b><div class="muted" style="color:#64748b">✅ 3/3 · Due today</div></div>
      <div class="float-card b"><b>🎉 Task completed!</b><div class="muted" style="color:#64748b">Sam moved it to Done</div></div>
    </div>
    <div class="auth-form-wrap">
      <form class="auth-card" id="auth-form">
        <h2>${reg ? 'Create your account' : 'Welcome back 👋'}</h2>
        <p class="muted" style="margin:0 0 20px">${reg ? 'Start organising your projects in seconds.' : 'Log in to continue to your boards.'}</p>
        <div class="error" id="auth-err"></div>
        ${reg ? `
          <div class="field"><label>Full name</label><input name="display_name" maxlength="40" placeholder="Jane Doe"></div>
          <div class="field"><label>Username</label><input name="username" required minlength="3" maxlength="20" pattern="[A-Za-z0-9_]+" placeholder="jane_doe"></div>
          <div class="field"><label>Email</label><input name="email" type="email" required placeholder="jane@example.com"></div>`
        : `<div class="field"><label>Username or email</label><input name="identifier" required autofocus></div>`}
        <div class="field"><label>Password</label><input name="password" type="password" required minlength="6" placeholder="At least 6 characters"></div>
        <button class="btn primary block" id="auth-btn">${reg ? 'Create account' : 'Log in'}</button>
        <p class="muted" style="text-align:center;margin-top:18px">${reg ? 'Already have an account? <a href="#/login">Log in</a>' : 'New to Taskly? <a href="#/register">Create an account</a>'}</p>
      </form>
    </div>
  </div>`;
  $('#auth-form').onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('#auth-btn'); btn.disabled = true;
    try {
      const r = await api(reg ? '/auth/register' : '/auth/login', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
      localStorage.setItem('token', r.token);
      state.me = r.user;
      await startSession();
      location.hash = '#/';
    } catch (err) { $('#auth-err').textContent = err.message; btn.disabled = false; }
  };
}

/* ---------- Dashboard ---------- */
async function dashboardPage() {
  appEl.innerHTML = '<div class="loading">Loading your workspace…</div>';
  const d = await api('/dashboard');
  const h = new Date().getHours();
  const greet = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  const s = d.stats;
  const stat = (ic, bg, n, label) => `<div class="stat"><div class="ic" style="background:${bg}">${ic}</div><div><b>${n}</b><span class="muted">${label}</span></div></div>`;
  appEl.innerHTML = `
  <div class="page">
    <div class="hero">
      <div><h1>${greet}, ${esc(state.me.display_name.split(' ')[0])} 👋</h1>
        <div class="muted">${s.open ? `You have ${s.open} open task${s.open > 1 ? 's' : ''}${s.overdue ? `, <b style="color:var(--danger)">${s.overdue} overdue</b>` : ''}.` : 'Nothing assigned to you right now — enjoy the calm!'}</div></div>
      <button class="btn primary" id="new-board">＋ New board</button>
    </div>
    <div class="stats">
      ${stat('🗂', '#e0e7ff', s.boards, 'Boards')}${stat('📌', '#fef3c7', s.open, 'Open tasks')}
      ${stat('⏰', '#fee2e2', s.overdue, 'Overdue')}${stat('✅', '#dcfce7', s.completed, 'Completed')}
    </div>
    <div class="dash-grid">
      <section>
        <div class="section-title">Your boards</div>
        <div class="boards-grid">
          ${d.boards.map((b) => {
            const pct = b.cards ? Math.round((b.done / b.cards) * 100) : 0;
            return `<div class="board-tile g-${b.theme}" data-id="${b.id}">
              <div><div class="em">${esc(b.emoji)}</div><h3>${esc(b.title)}</h3><p>${esc(b.description || (b.role === 'owner' ? 'Owned by you' : 'Shared with you'))}</p></div>
              <div><div class="bar"><i style="width:${pct}%"></i></div>
              <div class="tile-foot"><span>${b.done}/${b.cards} done</span><span class="stack">${b.members.slice(0, 4).map((m) => avatar(m, 'sm')).join('')}</span></div></div>
            </div>`;
          }).join('')}
          <div class="board-tile new" id="new-tile"><span style="font-size:1.6rem">＋</span>Create new board</div>
        </div>
      </section>
      <aside class="card-box">
        <div class="section-title">📌 My tasks</div>
        ${d.tasks.length ? d.tasks.map((t) => {
          const due = dueInfo(t.due_date, false);
          return `<div class="task" data-board="${t.board_id}" data-card="${t.id}">
            <div style="flex:1;min-width:0"><b>${esc(t.title)}</b>
            <div class="meta"><span class="pill">${esc(t.emoji)} ${esc(t.board_title)}</span><span class="pill">${esc(t.list_title)}</span>
            ${due ? `<span class="pill ${due.cls}">${due.label}</span>` : ''}${t.priority === 'high' ? '<span class="pill high">High</span>' : ''}</div></div></div>`;
        }).join('') : '<div class="empty">No open tasks assigned to you.<br>Assign yourself on a card!</div>'}
      </aside>
    </div>
  </div>`;
  $$('.board-tile[data-id]').forEach((el) => (el.onclick = () => (location.hash = '#/board/' + el.dataset.id)));
  $$('.task').forEach((el) => (el.onclick = () => (location.hash = `#/board/${el.dataset.board}?card=${el.dataset.card}`)));
  $('#new-board').onclick = $('#new-tile').onclick = newBoardModal;
}

function newBoardModal() {
  let emoji = EMOJIS[0], theme = 'ocean';
  const m = openModal(`<h3>Create a new board</h3>
    <div class="field"><label>Board title</label><input id="nb-title" maxlength="60" placeholder="e.g. Website Redesign" autofocus></div>
    <div class="field"><label>Description (optional)</label><input id="nb-desc" maxlength="200" placeholder="What is this project about?"></div>
    <div class="field"><label>Icon</label><div class="picker" id="nb-emoji">${EMOJIS.map((e) => `<button data-e="${e}" class="${e === emoji ? 'on' : ''}">${e}</button>`).join('')}</div></div>
    <div class="field"><label>Theme</label><div class="picker swatches" id="nb-theme">${THEMES.map((t) => `<button data-t="${t}" class="g-${t} ${t === theme ? 'on' : ''}"></button>`).join('')}</div></div>
    <div class="error" id="nb-err"></div>
    <div class="row end"><button class="btn ghost" id="nb-cancel">Cancel</button><button class="btn primary" id="nb-ok">Create board</button></div>`);
  $$('#nb-emoji button', m).forEach((b) => (b.onclick = () => { emoji = b.dataset.e; $$('#nb-emoji button', m).forEach((x) => x.classList.toggle('on', x === b)); }));
  $$('#nb-theme button', m).forEach((b) => (b.onclick = () => { theme = b.dataset.t; $$('#nb-theme button', m).forEach((x) => x.classList.toggle('on', x === b)); }));
  $('#nb-cancel', m).onclick = closeModal;
  $('#nb-ok', m).onclick = async () => {
    try {
      const r = await api('/boards', { method: 'POST', body: { title: $('#nb-title', m).value, description: $('#nb-desc', m).value, emoji, theme } });
      closeModal(); location.hash = '#/board/' + r.id;
    } catch (e) { $('#nb-err', m).textContent = e.message; }
  };
}

/* =========================================================
   Board page
   ========================================================= */
let B = null;                       // current board snapshot
let rtStatus = 'connecting';
let onlineIds = [];
let filters = { q: '', assignee: '', priority: '' };
let showActivity = false;
let pendingRender = false, reopenAdd = null, dragging = false;
let cardSortables = [], listSortable = null, reloadTimer = null;
const flashIds = new Set();
const isDoneName = (t) => /^(done|completed?|finished)$/i.test(t.trim());

async function boardPage(id, params) {
  RT.leaveBoard();
  B = null; filters = { q: '', assignee: '', priority: '' }; showActivity = false;
  appEl.innerHTML = '<div class="loading">Loading board…</div>';
  await loadBoard(id);
  RT.joinBoard(id, B.last_event_id);
  const cardId = Number(params.get('card'));
  if (cardId) { history.replaceState(null, '', `#/board/${id}`); openCard(cardId); }
}

// respectFocus=true is used for remote (live) updates so they never wipe what you are typing
async function loadBoard(id = B.board.id, respectFocus = false) {
  try {
    const snap = await api('/boards/' + id);
    B = snap;
    renderBoard(respectFocus);
    return snap;
  } catch (e) {
    if (e.status === 404) { toast('Board not found or access removed', 'error'); closeModal(); location.hash = '#/'; }
    throw e;
  }
}

const isEditing = () => {
  const a = document.activeElement;
  return a && a !== document.body && appEl.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName);
};

function cardHTML(c, U, L) {
  const due = dueInfo(c.due_date, c.completed);
  const lbls = c.labels.map((id) => L[id]).filter(Boolean);
  const assignees = c.assignees.map((id) => U[id]).filter(Boolean);
  return `<div class="card-item ${c.completed ? 'completed' : ''}" data-id="${c.id}" data-q="${esc((c.title + ' ' + c.description).toLowerCase())}" data-as="${c.assignees.join(',')}" data-pr="${c.priority}">
    ${lbls.length ? `<div class="lbls">${lbls.map((l) => `<span class="lbl" style="background:${esc(l.color)}" title="${esc(l.name)}"></span>`).join('')}</div>` : ''}
    <div class="ct"><button class="tick" data-act="toggle-done" title="Mark complete">✓</button><span>${esc(c.title)}</span></div>
    <div class="card-meta">
      ${c.priority === 'high' ? '<span class="pill high">▲ High</span>' : c.priority === 'low' ? '<span class="pill low">▼ Low</span>' : ''}
      ${due ? `<span class="pill ${due.cls}">🕒 ${due.label}</span>` : ''}
      ${c.description ? '<span class="stat-i" title="Has description">≡</span>' : ''}
      ${c.comment_count ? `<span class="stat-i">💬 ${c.comment_count}</span>` : ''}
      ${c.check_total ? `<span class="stat-i ${c.check_done === c.check_total ? 'ok' : ''}">☑ ${c.check_done}/${c.check_total}</span>` : ''}
      <span class="sp"></span>
      <span class="stack">${assignees.slice(0, 3).map((u) => avatar(u, 'sm')).join('')}</span>
    </div></div>`;
}

function renderBoard(respectFocus = false) {
  if (!B) return;
  if (dragging || (respectFocus && isEditing())) { pendingRender = true; return; }
  pendingRender = false;
  const prevScroll = $('.lists')?.scrollLeft || 0;
  const listScrolls = Object.fromEntries($$('.list[data-id]').map((l) => [l.dataset.id, $('.cards', l).scrollTop]));
  const { board, members, labels, lists, cards } = B;
  const U = Object.fromEntries(members.map((m) => [m.id, m]));
  const L = Object.fromEntries(labels.map((l) => [l.id, l]));
  const done = cards.filter((c) => c.completed).length;
  const pct = cards.length ? Math.round((done / cards.length) * 100) : 0;

  appEl.innerHTML = `
  <div class="board-wrap g-${board.theme}">
    <div class="board-top">
      <a class="btn glass sm" href="#/">← Boards</a>
      <h2>${esc(board.emoji)} ${esc(board.title)}</h2>
      <span class="live" id="live"><i></i><span></span></span>
      <div class="grow"></div>
      <div class="presence" id="presence"></div>
      <button class="btn glass sm" data-act="members">👥 Members</button>
      <button class="btn glass sm" data-act="activity">🕘 Activity</button>
      ${B.role === 'owner' ? '<button class="btn glass sm" data-act="settings">⚙ Settings</button>' : ''}
    </div>
    <div class="filter-bar">
      <input id="f-q" placeholder="🔍 Filter cards  ( / )" value="${esc(filters.q)}">
      <select id="f-as"><option value="">All members</option><option value="me" ${filters.assignee === 'me' ? 'selected' : ''}>Assigned to me</option><option value="unassigned" ${filters.assignee === 'unassigned' ? 'selected' : ''}>Unassigned</option>
        ${members.map((m) => `<option value="${m.id}" ${String(filters.assignee) === String(m.id) ? 'selected' : ''}>${esc(m.display_name)}</option>`).join('')}</select>
      <select id="f-pr"><option value="">Any priority</option>${['high', 'medium', 'low'].map((p) => `<option value="${p}" ${filters.priority === p ? 'selected' : ''}>${p[0].toUpperCase() + p.slice(1)}</option>`).join('')}</select>
      <button class="btn glass sm hidden" data-act="clear-filters" id="f-clear">Clear</button>
      <div class="board-progress"><span>${done}/${cards.length} complete</span><div class="bar"><i style="width:${pct}%"></i></div><span>${pct}%</span></div>
    </div>
    <div class="lists">
      ${lists.map((l) => {
        const lc = cards.filter((c) => c.list_id === l.id);
        return `<section class="list" data-id="${l.id}">
          <header class="list-head"><h3>${esc(l.title)}</h3><span class="count">${lc.length}</span>
            <span class="acts"><button class="icon-btn" data-act="rename-list" title="Rename">✎</button><button class="icon-btn" data-act="delete-list" title="Delete list">🗑</button></span></header>
          <div class="cards" data-id="${l.id}">${lc.map((c) => cardHTML(c, U, L)).join('')}</div>
          <footer class="list-foot"><button class="add-card-btn" data-act="add-card">＋ Add a card</button></footer>
        </section>`;
      }).join('')}
      <div class="list add-list" id="add-list-box"><button class="add-list-btn" data-act="add-list">＋ Add another list</button></div>
    </div>
    ${showActivity ? activityPanelHTML() : ''}
  </div>`;

  $('.lists').scrollLeft = prevScroll;
  $$('.list[data-id]').forEach((l) => { if (listScrolls[l.dataset.id]) $('.cards', l).scrollTop = listScrolls[l.dataset.id]; });
  initSortable();
  applyFilters();
  updateLive();
  updatePresence();
  for (const id of flashIds) $(`.card-item[data-id="${id}"]`)?.classList.add('flash');
  flashIds.clear();
  if (reopenAdd) { const l = $(`.list[data-id="${reopenAdd}"]`); reopenAdd = null; if (l) showAddCard(l); }
}

function activityPanelHTML() {
  return `<aside class="activity-panel"><div class="row" style="justify-content:space-between;margin-bottom:8px"><h3>Board activity</h3><button class="icon-btn" data-act="activity">✕</button></div>
    ${B.activity.length ? B.activity.map((a) => `<div class="act" ${a.card_id ? `data-act="open-activity" data-card="${a.card_id}" style="cursor:pointer"` : ''}>
      <span class="av sm" style="background:${esc(a.color)}">${esc(initials(a.display_name))}</span>
      <div><b>${esc(a.display_name)}</b> ${esc(a.text)}<div class="muted">${timeAgo(a.created_at)}</div></div></div>`).join('') : '<div class="empty">No activity yet</div>'}</aside>`;
}

function updateLive() {
  const el = $('#live'); if (!el) return;
  el.className = 'live ' + rtStatus;
  $('span', el).textContent = { live: 'Live', offline: 'Reconnecting…', connecting: 'Connecting…', polling: 'Auto-sync' }[rtStatus];
  el.title = rtStatus === 'live' ? 'Connected via WebSocket — changes appear instantly' : rtStatus === 'polling' ? 'Syncing every few seconds' : 'Connection lost, retrying…';
}
function updatePresence() {
  const el = $('#presence'); if (!el || !B) return;
  const online = B.members.filter((m) => onlineIds.includes(m.id));
  const offline = B.members.filter((m) => !onlineIds.includes(m.id));
  el.innerHTML = [...online.map((m) => avatar(m).replace('class="av ', 'class="av on ')), ...offline.map((m) => avatar(m).replace('class="av ', 'class="av off '))].slice(0, 7).join('');
}
RT.onPresence = (ids) => { onlineIds = ids; updatePresence(); };

RT.onEvent = (ev) => {
  if (!B || ev.actor_id === state.me.id) return;
  const live = $('#live'); if (live) { live.classList.add('flash'); setTimeout(() => live.classList.remove('flash'), 500); }
  if (ev.payload && ev.payload.card_id) flashIds.add(ev.payload.card_id);
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(async () => {
    try { await loadBoard(B.board.id, true); if (openCardId) refreshCard(); } catch {}
  }, 200);
};

/* ---------- Filters ---------- */
function applyFilters() {
  const f = filters;
  const active = !!(f.q || f.assignee || f.priority);
  $$('.card-item').forEach((el) => {
    let ok = true;
    if (f.q) ok = el.dataset.q.includes(f.q.toLowerCase());
    if (ok && f.priority) ok = el.dataset.pr === f.priority;
    if (ok && f.assignee) {
      const as = el.dataset.as.split(',').filter(Boolean);
      ok = f.assignee === 'unassigned' ? as.length === 0 : as.includes(String(f.assignee === 'me' ? state.me.id : f.assignee));
    }
    el.classList.toggle('hide', !ok);
  });
  cardSortables.forEach((s) => s.option('disabled', active)); // dragging while filtered would break ordering
  $('#f-clear')?.classList.toggle('hidden', !active);
}

/* ---------- Drag & drop ---------- */
function initSortable() {
  cardSortables.forEach((s) => s.destroy()); cardSortables = [];
  if (listSortable) { listSortable.destroy(); listSortable = null; }
  if (typeof Sortable === 'undefined') return;
  $$('.cards').forEach((el) => cardSortables.push(Sortable.create(el, {
    group: 'cards', animation: 160, ghostClass: 'drag-ghost', chosenClass: 'drag-chosen', dragClass: 'drag-dragging',
    delay: 120, delayOnTouchOnly: true, filter: '.tick', preventOnFilter: false,
    onStart: () => (dragging = true), onEnd: onCardDrop,
  })));
  listSortable = Sortable.create($('.lists'), {
    animation: 180, handle: '.list-head', draggable: '.list[data-id]', ghostClass: 'drag-ghost',
    onStart: () => (dragging = true), onEnd: onListDrop,
  });
}

async function onCardDrop(evt) {
  dragging = false;
  const id = Number(evt.item.dataset.id), listId = Number(evt.to.dataset.id);
  if (evt.from === evt.to && evt.oldIndex === evt.newIndex) { if (pendingRender) renderBoard(); return; }
  const card = B.cards.find((c) => c.id === id);
  const fromList = B.lists.find((l) => l.id === card.list_id), toList = B.lists.find((l) => l.id === listId);
  try {
    await api(`/cards/${id}/move`, { method: 'POST', body: { list_id: listId, index: evt.newIndex } });
    if (fromList.id !== toList.id) {
      if (isDoneName(toList.title) && !card.completed) { await api('/cards/' + id, { method: 'PUT', body: { completed: true } }); celebrate(); }
      else if (!isDoneName(toList.title) && card.completed && isDoneName(fromList.title)) await api('/cards/' + id, { method: 'PUT', body: { completed: false } });
    }
  } catch (e) { toast(e.message, 'error'); }
  loadBoard().catch(() => {});
}
async function onListDrop() {
  dragging = false;
  const ids = $$('.lists > .list[data-id]').map((el) => Number(el.dataset.id));
  try { await api(`/boards/${B.board.id}/lists-order`, { method: 'PUT', body: { ids } }); } catch (e) { toast(e.message, 'error'); }
  loadBoard().catch(() => {});
}

/* ---------- Inline forms ---------- */
function showAddCard(listEl) {
  const foot = $('.list-foot', listEl);
  foot.innerHTML = `<form class="add-form"><textarea rows="2" maxlength="120" placeholder="Enter a title for this card…"></textarea>
    <div class="row"><button class="btn primary sm">Add card</button><button type="button" class="btn ghost sm" data-act="cancel-add">✕</button></div></form>`;
  const ta = $('textarea', foot); ta.focus();
  const cards = $('.cards', listEl); cards.scrollTop = cards.scrollHeight;
  ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('form', foot).requestSubmit(); } if (e.key === 'Escape') cancelAdd(listEl); };
  $('form', foot).onsubmit = async (e) => {
    e.preventDefault();
    const title = ta.value.trim(); if (!title) return;
    try { await api(`/lists/${listEl.dataset.id}/cards`, { method: 'POST', body: { title } }); reopenAdd = Number(listEl.dataset.id); await loadBoard(); }
    catch (err) { toast(err.message, 'error'); }
  };
}
function cancelAdd(listEl) {
  $('.list-foot', listEl).innerHTML = '<button class="add-card-btn" data-act="add-card">＋ Add a card</button>';
  if (pendingRender) renderBoard(true);
}
function showAddList() {
  const box = $('#add-list-box');
  box.innerHTML = `<form class="add-form"><input maxlength="60" placeholder="Enter list title…"><div class="row"><button class="btn primary sm">Add list</button><button type="button" class="btn glass sm" data-act="cancel-list">✕</button></div></form>`;
  const input = $('input', box); input.focus();
  $('form', box).onsubmit = async (e) => {
    e.preventDefault();
    if (!input.value.trim()) return;
    try { await api(`/boards/${B.board.id}/lists`, { method: 'POST', body: { title: input.value } }); await loadBoard(); }
    catch (err) { toast(err.message, 'error'); }
  };
}

/* ---------- Board-level click handling (event delegation) ---------- */
appEl.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-act]');
  const listEl = e.target.closest('.list[data-id]');
  try {
    if (t) {
      const act = t.dataset.act;
      if (act === 'toggle-done') {
        e.stopPropagation();
        const id = Number(t.closest('.card-item').dataset.id);
        const c = B.cards.find((x) => x.id === id);
        await api('/cards/' + id, { method: 'PUT', body: { completed: !c.completed } });
        if (!c.completed) celebrate({ origin: { x: e.clientX / innerWidth, y: e.clientY / innerHeight }, particleCount: 70 });
        await loadBoard();
      }
      else if (act === 'add-card') showAddCard(listEl);
      else if (act === 'cancel-add') cancelAdd(listEl);
      else if (act === 'add-list') showAddList();
      else if (act === 'cancel-list') { $('#add-list-box').innerHTML = '<button class="add-list-btn" data-act="add-list">＋ Add another list</button>'; if (pendingRender) renderBoard(true); }
      else if (act === 'rename-list') {
        const l = B.lists.find((x) => x.id === Number(listEl.dataset.id));
        const title = await promptDialog('Rename list', l.title);
        if (title) { await api('/lists/' + l.id, { method: 'PUT', body: { title } }); await loadBoard(); }
      }
      else if (act === 'delete-list') {
        const l = B.lists.find((x) => x.id === Number(listEl.dataset.id));
        const n = B.cards.filter((c) => c.list_id === l.id).length;
        if (await confirmDialog(`Delete “${l.title}”${n ? ` and its ${n} card${n > 1 ? 's' : ''}` : ''}?`)) { await api('/lists/' + l.id, { method: 'DELETE' }); await loadBoard(); }
      }
      else if (act === 'members') membersModal();
      else if (act === 'settings') settingsModal();
      else if (act === 'activity') { showActivity = !showActivity; renderBoard(); }
      else if (act === 'open-activity') openCard(Number(t.dataset.card));
      else if (act === 'clear-filters') { filters = { q: '', assignee: '', priority: '' }; $('#f-q').value = ''; $('#f-as').value = ''; $('#f-pr').value = ''; applyFilters(); }
      return;
    }
    const card = e.target.closest('.card-item');
    if (card) openCard(Number(card.dataset.id));
  } catch (err) { toast(err.message, 'error'); }
});
appEl.addEventListener('input', (e) => {
  if (e.target.id === 'f-q') { filters.q = e.target.value.trim(); applyFilters(); }
});
appEl.addEventListener('change', (e) => {
  if (e.target.id === 'f-as') { filters.assignee = e.target.value; applyFilters(); }
  if (e.target.id === 'f-pr') { filters.priority = e.target.value; applyFilters(); }
});
appEl.addEventListener('focusout', () => setTimeout(() => { if (pendingRender && !isEditing() && !dragging) renderBoard(true); }, 60));
document.addEventListener('keydown', (e) => {
  if (e.key === '/' && B && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) { e.preventDefault(); $('#f-q')?.focus(); }
});

/* =========================================================
   Card modal
   ========================================================= */
let openCardId = null, CD = null;

async function openCard(id) {
  try { CD = await api('/cards/' + id); } catch (e) { toast(e.message, 'error'); return; }
  openCardId = id;
  const m = openModal(`
  <div class="card-modal">
    <div class="cm-main">
      <input class="cm-title" id="cm-title" maxlength="120" value="${esc(CD.title)}">
      <div class="muted" style="margin-left:0">in list <b id="cm-list"></b></div>
      <div class="cm-section"><h4>📝 Description</h4>
        <textarea id="cm-desc" maxlength="2000" placeholder="Add a more detailed description…">${esc(CD.description)}</textarea>
        <div class="row" style="margin-top:8px"><button class="btn primary sm" data-cm="save-desc">Save description</button></div></div>
      <div class="cm-section" id="cm-check"></div>
      <div class="cm-section"><h4>💬 Comments</h4>
        <form id="cm-comment-form"><textarea id="cm-comment" maxlength="500" placeholder="Write a comment… use @username to mention a teammate"></textarea>
        <div class="row" style="margin-top:8px"><button class="btn primary sm">Comment</button></div></form>
        <div id="cm-comments"></div></div>
      <div class="cm-section"><h4>🕘 Activity</h4><div id="cm-activity"></div></div>
    </div>
    <aside class="cm-side" id="cm-side"></aside>
  </div>`, { wide: true, onClose: () => { openCardId = null; CD = null; if (pendingRender) renderBoard(true); } });
  bindCardModal(m);
  renderCardParts(true);
}

async function refreshCard(force = false) {
  if (!openCardId) return;
  try { CD = await api('/cards/' + openCardId); renderCardParts(false, force); }
  catch (e) { if (e.status === 404) { closeModal(); toast('This card was deleted', 'error'); } }
}
async function cardChanged() { await refreshCard(true); await loadBoard(); }

const idleSet = (el, html, force) => { if (el && (force || !el.contains(document.activeElement))) el.innerHTML = html; };

function renderCardParts(first, force = false) {
  if (!CD) return;
  const m = $('.modal'); if (!m) return;
  $('#cm-list', m).textContent = CD.list_title;
  if (first || document.activeElement !== $('#cm-title', m)) $('#cm-title', m).value = CD.title;
  if (first || document.activeElement !== $('#cm-desc', m)) $('#cm-desc', m).value = CD.description;

  const assigned = new Set(CD.assignees.map((a) => a.id));
  const labelSet = new Set(CD.labels);
  idleSet($('#cm-side', m), `
    <button class="btn complete-btn ${CD.completed ? 'on' : ''}" data-cm="complete">${CD.completed ? '✓ Completed' : '○ Mark complete'}</button>
    <h5>Assignees</h5>
    ${B.members.map((u) => `<button class="chip ${assigned.has(u.id) ? 'on' : ''}" data-cm="assign" data-id="${u.id}">${avatar(u, 'sm')}<span>${esc(u.display_name)}</span><span class="chk">${assigned.has(u.id) ? '✓' : ''}</span></button>`).join('')}
    <h5>Labels</h5>
    ${B.labels.map((l) => `<button class="lbl-chip ${labelSet.has(l.id) ? 'on' : ''}" style="background:${esc(l.color)};color:${esc(l.color)}" data-cm="label" data-id="${l.id}"><span style="color:#fff">${esc(l.name || 'Label')}</span><span style="color:#fff">${labelSet.has(l.id) ? '✓' : ''}</span></button>`).join('')}
    <h5>Priority</h5>
    <select id="cm-priority">${['low', 'medium', 'high'].map((p) => `<option value="${p}" ${CD.priority === p ? 'selected' : ''}>${p[0].toUpperCase() + p.slice(1)}</option>`).join('')}</select>
    <h5>Due date</h5>
    <input type="date" id="cm-due" value="${esc(CD.due_date || '')}">
    <h5>Danger zone</h5>
    <button class="btn danger sm" data-cm="delete">🗑 Delete card</button>`, force);

  const total = CD.checklist.length, done = CD.checklist.filter((i) => i.done).length;
  idleSet($('#cm-check', m), `<h4>☑ Checklist ${total ? `<span class="muted">${done}/${total}</span>` : ''}</h4>
    ${total ? `<div class="bar dark" style="margin:0 0 10px"><i style="width:${Math.round((done / total) * 100)}%"></i></div>` : ''}
    ${CD.checklist.map((i) => `<div class="check-item ${i.done ? 'done' : ''}"><input type="checkbox" data-check="${i.id}" ${i.done ? 'checked' : ''}><span>${esc(i.text)}</span><button class="icon-btn" data-cm="check-del" data-id="${i.id}">✕</button></div>`).join('')}
    <form id="cm-check-form" class="row" style="margin-top:8px"><input class="plain" id="cm-check-new" maxlength="120" placeholder="Add an item…"><button class="btn sm">Add</button></form>`, force);

  idleSet($('#cm-comments', m), CD.comments.length
    ? CD.comments.map((c) => `<div class="comment">${avatar(c)}<div class="bubble"><b>${esc(c.display_name)}</b> <span class="muted">${timeAgo(c.created_at)}</span>
        ${(c.user_id === state.me.id || B.role === 'owner') ? `<button class="icon-btn" style="float:right" data-cm="comment-del" data-id="${c.id}">✕</button>` : ''}
        <div>${withMentions(c.content)}</div></div></div>`).join('')
    : '<div class="muted" style="margin-top:10px">No comments yet — start the conversation.</div>', force);

  $('#cm-activity', m).innerHTML = CD.activity.map((a) => `<div class="act"><span class="av sm" style="background:${esc(a.color)}">${esc(initials(a.display_name))}</span>
    <div><b>${esc(a.display_name)}</b> ${esc(a.text)} <span class="muted">· ${timeAgo(a.created_at)}</span></div></div>`).join('');
}

function bindCardModal(m) {
  const act = async (fn) => { try { await fn(); await cardChanged(); } catch (e) { toast(e.message, 'error'); } };
  const put = (body) => api('/cards/' + openCardId, { method: 'PUT', body });

  m.addEventListener('click', (e) => {
    const t = e.target.closest('[data-cm]'); if (!t) return;
    const k = t.dataset.cm, id = Number(t.dataset.id);
    if (k === 'complete') act(async () => { const willComplete = !CD.completed; await put({ completed: willComplete }); if (willComplete) celebrate(); });
    else if (k === 'save-desc') act(async () => { await put({ description: $('#cm-desc', m).value }); toast('Description saved', 'ok'); });
    else if (k === 'assign') act(() => {
      const ids = new Set(CD.assignees.map((a) => a.id)); ids.has(id) ? ids.delete(id) : ids.add(id);
      return api(`/cards/${openCardId}/assignees`, { method: 'PUT', body: { user_ids: [...ids] } });
    });
    else if (k === 'label') act(() => {
      const ids = new Set(CD.labels); ids.has(id) ? ids.delete(id) : ids.add(id);
      return api(`/cards/${openCardId}/labels`, { method: 'PUT', body: { label_ids: [...ids] } });
    });
    else if (k === 'check-del') act(() => api('/checklist/' + id, { method: 'DELETE' }));
    else if (k === 'comment-del') act(() => api('/comments/' + id, { method: 'DELETE' }));
    else if (k === 'delete') {
      const cid = openCardId;
      confirmDialog('Delete this card?').then(async (ok) => {
        if (!ok) return openCard(cid);
        try { await api('/cards/' + cid, { method: 'DELETE' }); toast('Card deleted', 'ok'); await loadBoard(); } catch (err) { toast(err.message, 'error'); }
      });
    }
  });

  m.addEventListener('change', (e) => {
    if (e.target.dataset.check) {
      act(async () => {
        await api('/checklist/' + e.target.dataset.check, { method: 'PUT', body: { done: e.target.checked } });
        const left = CD.checklist.filter((i) => !i.done && String(i.id) !== e.target.dataset.check).length;
        if (e.target.checked && left === 0) celebrate({ particleCount: 60 });
      });
    }
    else if (e.target.id === 'cm-priority') act(() => put({ priority: e.target.value }));
    else if (e.target.id === 'cm-due') act(() => put({ due_date: e.target.value || '' }));
  });

  m.addEventListener('submit', (e) => {
    e.preventDefault();
    if (e.target.id === 'cm-check-form') {
      const inp = $('#cm-check-new', m); const text = inp.value.trim(); if (!text) return;
      act(async () => { await api(`/cards/${openCardId}/checklist`, { method: 'POST', body: { text } }); inp.value = ''; }).then(() => $('#cm-check-new')?.focus());
    } else if (e.target.id === 'cm-comment-form') {
      const ta = $('#cm-comment', m); const content = ta.value.trim(); if (!content) return;
      act(async () => { await api(`/cards/${openCardId}/comments`, { method: 'POST', body: { content } }); ta.value = ''; });
    }
  });

  m.addEventListener('focusout', (e) => {
    if (e.target.id === 'cm-title' && CD && e.target.value.trim() && e.target.value.trim() !== CD.title) act(() => put({ title: e.target.value }));
  });
  $('#cm-title', m).addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
}

/* =========================================================
   Members & settings modals
   ========================================================= */
function membersModal() {
  const render = () => {
    const m = $('.modal'); if (!m) return;
    m.innerHTML = `<button class="modal-x">✕</button><h3>👥 Board members (${B.members.length})</h3>
      <form id="inv-form" class="row" style="margin-bottom:14px"><input class="input" id="inv-in" placeholder="Invite by username or email"><button class="btn primary">Invite</button></form>
      <div class="error" id="inv-err"></div>
      ${B.members.map((u) => `<div class="member-row">${avatar(u, 'lg')}
        <div class="grow"><b>${esc(u.display_name)}</b> ${onlineIds.includes(u.id) ? '<span class="dot-on" title="Online"></span>' : ''}<div class="muted">@${esc(u.username)} · ${u.role}</div></div>
        ${u.role !== 'owner' && (B.role === 'owner' || u.id === state.me.id) ? `<button class="btn ghost sm" data-rm="${u.id}">${u.id === state.me.id ? 'Leave' : 'Remove'}</button>` : ''}</div>`).join('')}`;
    $('.modal-x', m).onclick = closeModal;
    $('#inv-form', m).onsubmit = async (e) => {
      e.preventDefault();
      try { await api(`/boards/${B.board.id}/members`, { method: 'POST', body: { identifier: $('#inv-in', m).value } }); await loadBoard(); toast('Member added', 'ok'); render(); }
      catch (err) { $('#inv-err', m).textContent = err.message; }
    };
    $$('[data-rm]', m).forEach((b) => (b.onclick = async () => {
      const uid = Number(b.dataset.rm);
      if (!(await confirmDialog(uid === state.me.id ? 'Leave this board?' : 'Remove this member?', uid === state.me.id ? 'Leave' : 'Remove'))) return;
      try {
        await api(`/boards/${B.board.id}/members/${uid}`, { method: 'DELETE' });
        if (uid === state.me.id) { location.hash = '#/'; return; }
        await loadBoard(); membersModal();
      } catch (err) { toast(err.message, 'error'); }
    }));
  };
  openModal('');
  render();
}

function settingsModal() {
  let emoji = B.board.emoji, theme = B.board.theme;
  const labelEdits = {};
  const m = openModal(`<h3>⚙ Board settings</h3>
    <div class="field"><label>Title</label><input id="bs-title" maxlength="60" value="${esc(B.board.title)}"></div>
    <div class="field"><label>Description</label><input id="bs-desc" maxlength="200" value="${esc(B.board.description)}"></div>
    <div class="field"><label>Icon</label><div class="picker" id="bs-emoji">${EMOJIS.map((e) => `<button data-e="${e}" class="${e === emoji ? 'on' : ''}">${e}</button>`).join('')}</div></div>
    <div class="field"><label>Theme</label><div class="picker swatches" id="bs-theme">${THEMES.map((t) => `<button data-t="${t}" class="g-${t} ${t === theme ? 'on' : ''}"></button>`).join('')}</div></div>
    <div class="field"><label>Labels</label>${B.labels.map((l) => `<div class="row" style="margin-bottom:6px"><input type="color" data-lc="${l.id}" value="${esc(l.color)}" style="width:42px;height:36px;padding:2px;border:1px solid var(--border);border-radius:8px;background:none"><input class="input" data-ln="${l.id}" maxlength="20" value="${esc(l.name)}" placeholder="Label name"></div>`).join('')}</div>
    <div class="row" style="justify-content:space-between;margin-top:18px"><button class="btn danger sm" id="bs-del">Delete board</button><button class="btn primary" id="bs-save">Save changes</button></div>`);
  $$('#bs-emoji button', m).forEach((b) => (b.onclick = () => { emoji = b.dataset.e; $$('#bs-emoji button', m).forEach((x) => x.classList.toggle('on', x === b)); }));
  $$('#bs-theme button', m).forEach((b) => (b.onclick = () => { theme = b.dataset.t; $$('#bs-theme button', m).forEach((x) => x.classList.toggle('on', x === b)); }));
  $$('[data-lc],[data-ln]', m).forEach((i) => (i.oninput = () => { const id = i.dataset.lc || i.dataset.ln; labelEdits[id] = true; }));
  $('#bs-save', m).onclick = async () => {
    try {
      await api('/boards/' + B.board.id, { method: 'PUT', body: { title: $('#bs-title', m).value, description: $('#bs-desc', m).value, emoji, theme } });
      for (const id of Object.keys(labelEdits)) {
        await api('/labels/' + id, { method: 'PUT', body: { name: $(`[data-ln="${id}"]`, m).value, color: $(`[data-lc="${id}"]`, m).value } });
      }
      closeModal(); await loadBoard(); toast('Board updated', 'ok');
    } catch (e) { toast(e.message, 'error'); }
  };
  $('#bs-del', m).onclick = async () => {
    if (!(await confirmDialog(`Delete board “${B.board.title}” and everything in it?`))) return;
    try { await api('/boards/' + B.board.id, { method: 'DELETE' }); toast('Board deleted', 'ok'); location.hash = '#/'; } catch (e) { toast(e.message, 'error'); }
  };
}

/* =========================================================
   Router
   ========================================================= */
const routes = [
  [/^\/$/, () => dashboardPage()],
  [/^\/board\/(\d+)$/, (id, params) => boardPage(Number(id), params)],
  [/^\/login$/, () => authPage('login')],
  [/^\/register$/, () => authPage('register')],
];

async function route() {
  const [path, qs] = (location.hash.slice(1) || '/').split('?');
  const params = new URLSearchParams(qs || '');
  const isAuth = path === '/login' || path === '/register';
  if (!state.me && !isAuth) { location.hash = '#/login'; return; }
  if (state.me && isAuth) { location.hash = '#/'; return; }
  closeModal();
  if (!path.startsWith('/board/')) { RT.leaveBoard(); B = null; }
  for (const [re, fn] of routes) {
    const m = path.match(re);
    if (m) {
      try { await fn(...m.slice(1), params); }
      catch (err) { if (!B) appEl.innerHTML = `<div class="page"><div class="card-box empty">${esc(err.message)}<br><br><a class="btn primary" href="#/">Back to dashboard</a></div></div>`; }
      window.scrollTo(0, 0);
      return;
    }
  }
  appEl.innerHTML = '<div class="page"><div class="card-box empty">Page not found</div></div>';
}
window.addEventListener('hashchange', route);

(async function init() {
  if (localStorage.getItem('token')) {
    try { state.me = await api('/auth/me'); await startSession(); }
    catch { localStorage.removeItem('token'); state.me = null; }
  }
  route();
})();
