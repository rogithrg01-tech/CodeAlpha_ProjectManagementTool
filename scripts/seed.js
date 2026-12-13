// Fills the database with demo users, two boards, cards, comments and notifications.
//   npm run seed        (uses the same database as the app: local.db, or Turso if configured in .env)
// Demo logins:  alice / bob / carol   — password: password123
require('dotenv').config();
const bcrypt = require('bcryptjs');
const db = require('../server/db');

const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const LABELS = [['Bug', '#ef4444'], ['Feature', '#22c55e'], ['Design', '#a855f7'], ['Urgent', '#f97316'], ['Docs', '#3b82f6'], ['Research', '#eab308']];
const LISTS = ['To Do', 'In Progress', 'Review', 'Done'];

async function makeBoard(owner, members, title, description, emoji, theme, cards) {
  const b = (await db.run('INSERT INTO boards (owner_id, title, description, emoji, theme) VALUES (?,?,?,?,?)', [owner, title, description, emoji, theme])).id;
  for (const m of members) await db.run('INSERT INTO board_members (board_id, user_id, role) VALUES (?,?,?)', [b, m, m === owner ? 'owner' : 'member']);
  const listIds = [], labelIds = [];
  for (const [i, t] of LISTS.entries()) listIds.push((await db.run('INSERT INTO lists (board_id, title, position) VALUES (?,?,?)', [b, t, i])).id);
  for (const [n, c] of LABELS) labelIds.push((await db.run('INSERT INTO labels (board_id, name, color) VALUES (?,?,?)', [b, n, c])).id);
  const pos = [0, 0, 0, 0];
  for (const c of cards) {
    const id = (await db.run(
      'INSERT INTO cards (board_id, list_id, title, description, position, priority, due_date, completed, created_by) VALUES (?,?,?,?,?,?,?,?,?)',
      [b, listIds[c.list], c.title, c.desc || '', pos[c.list]++, c.priority || 'medium', c.due ?? null, c.list === 3 ? 1 : 0, owner])).id;
    for (const u of c.who || []) await db.run('INSERT INTO card_assignees (card_id, user_id) VALUES (?,?)', [id, u]);
    for (const l of c.labels || []) await db.run('INSERT INTO card_labels (card_id, label_id) VALUES (?,?)', [id, labelIds[l]]);
    for (const [i, [text, done]] of (c.check || []).entries()) await db.run('INSERT INTO checklist_items (card_id, text, done, position) VALUES (?,?,?,?)', [id, text, done ? 1 : 0, i]);
    for (const [u, text] of c.comments || []) await db.run('INSERT INTO comments (card_id, user_id, content) VALUES (?,?,?)', [id, u, text]);
    await db.run('INSERT INTO activity (board_id, card_id, user_id, text) VALUES (?,?,?,?)', [b, id, owner, `created this card in “${LISTS[c.list]}”`]);
    c.id = id;
  }
  await db.run('INSERT INTO activity (board_id, card_id, user_id, text) VALUES (?,?,?,?)', [b, null, owner, 'created this board']);
  return b;
}

(async () => {
  await db.ready();
  if (await db.get("SELECT 1 x FROM users WHERE username='alice'")) { console.log('Demo data already exists — nothing to do.'); return; }
  const hash = bcrypt.hashSync('password123', 10);
  const u = {};
  for (const [name, full, color] of [['alice', 'Alice Johnson', '#6366f1'], ['bob', 'Bob Smith', '#ec4899'], ['carol', 'Carol Diaz', '#10b981']]) {
    u[name] = (await db.run('INSERT INTO users (username, email, password_hash, display_name, color) VALUES (?,?,?,?,?)', [name, `${name}@demo.com`, hash, full, color])).id;
  }
  const team = [u.alice, u.bob, u.carol];

  const cards = [
    { list: 0, title: 'Write homepage copy', desc: 'Hero headline, three feature blurbs and a call to action.', priority: 'medium', due: day(4), who: [u.carol], labels: [4], check: [['Hero headline', 1], ['Feature blurbs', 0], ['CTA text', 0]] },
    { list: 0, title: 'Audit accessibility (WCAG AA)', priority: 'high', due: day(-1), who: [u.bob], labels: [3, 0], comments: [[u.alice, 'This is overdue — @bob can you take a look today?']] },
    { list: 0, title: 'Collect competitor screenshots', priority: 'low', labels: [5] },
    { list: 1, title: 'Design new landing page', desc: 'Figma mockups for desktop and mobile.', priority: 'high', due: day(1), who: [u.alice, u.bob], labels: [2, 3], check: [['Wireframes', 1], ['Desktop mockup', 1], ['Mobile mockup', 0], ['Design review', 0]], comments: [[u.bob, 'Wireframes are uploaded to Figma 🎨'], [u.alice, 'Great, starting on the mobile version next.']] },
    { list: 1, title: 'Set up analytics events', priority: 'medium', due: day(6), who: [u.carol], labels: [1] },
    { list: 2, title: 'Review pricing page layout', priority: 'medium', due: day(0), who: [u.alice], labels: [2] },
    { list: 3, title: 'Choose colour palette', priority: 'low', who: [u.alice], labels: [2] },
    { list: 3, title: 'Kick-off meeting', desc: 'Agree scope, owners and timeline.', priority: 'medium', who: team },
  ];
  const b1 = await makeBoard(u.alice, team, 'Website Redesign', 'Launch the new marketing site', '🎨', 'grape', cards);

  const b2cards = [
    { list: 0, title: 'Push notification service', priority: 'high', due: day(8), who: [u.bob], labels: [1] },
    { list: 1, title: 'Login screen (iOS & Android)', priority: 'medium', who: [u.carol, u.bob], labels: [1, 2], check: [['iOS', 1], ['Android', 0]] },
    { list: 2, title: 'Fix crash on startup', priority: 'high', who: [u.bob], labels: [0, 3] },
    { list: 3, title: 'Project setup & CI', priority: 'low', who: [u.alice] },
  ];
  await makeBoard(u.alice, [u.alice, u.bob], 'Mobile App', 'Cross-platform app sprint', '📱', 'sunset', b2cards);

  await db.run("INSERT INTO notifications (user_id, actor_id, type, board_id, card_id, text) VALUES (?,?,?,?,?,?)", [u.bob, u.alice, 'mention', b1, cards[1].id, 'mentioned you in “Audit accessibility (WCAG AA)”']);
  await db.run("INSERT INTO notifications (user_id, actor_id, type, board_id, card_id, text) VALUES (?,?,?,?,?,?)", [u.bob, u.alice, 'assign', b1, cards[3].id, 'assigned you to “Design new landing page”']);

  console.log('✅ Demo data created.\n   Log in with  alice / bob / carol   password: password123');
})().catch((e) => { console.error(e); process.exit(1); });
