# CodeAlpha_ProjectManagementTool

**Taskly** – a collaborative project-management tool (Trello / Asana style) built for the
**CodeAlpha Full Stack Development Internship – Task 3**.

Boards → lists → task cards, with teams, comments, notifications and **real-time updates**.

## ✨ Features
| Area | What you get |
|---|---|
| **Authentication** | Register / login (username or email), bcrypt-hashed passwords, JWT sessions, rate-limited auth routes, edit profile & avatar colour |
| **Project boards** | Create group projects with icon + 8 colour themes, progress bar, board settings, delete board |
| **Lists & task cards** | Add / rename / delete / **drag-reorder lists**, **drag & drop cards** between lists |
| **Task details** | Description, **assign members**, coloured **labels** (editable), **priority**, **due date** (overdue / today badges), **checklists with progress**, mark complete |
| **Collaboration** | Invite members by username/email, **comments on every card**, **@mentions**, activity log (per card and per board) |
| **Notifications** | Bell with unread badge for: assigned to a card, comments, @mentions, board invites, completed or moved cards |
| **Real-time** | **WebSockets** push every change instantly (cards, comments, members, notifications) + **who is online** on the board |
| **Dashboard** | Stats (boards / open / overdue / completed), **My tasks** across all boards, board progress tiles |
| **Interactive extras** | Confetti when you complete a card, auto-complete when dragged into **Done**, live card filter (text / member / priority), keyboard shortcut `/`, dark mode, toasts, animations, responsive layout |

## 🧰 Tech stack
| Layer | Technology |
|---|---|
| Frontend | HTML, CSS, vanilla JavaScript (single-page app), SortableJS (drag & drop), canvas-confetti |
| Backend | Node.js, Express.js REST API, `ws` WebSockets |
| Database | SQLite via **libSQL** – a local file in development, **Turso** (cloud SQLite) in production |
| Security | bcryptjs, JWT, helmet, express-rate-limit, access checks on every board/card, HTML escaping |
| Hosting | Vercel (serverless API + static frontend) |

## 📁 Project structure
```
CodeAlpha_ProjectManagementTool/
├── api/index.js            ← Vercel serverless entry
├── server.js               ← Local entry (HTTP + WebSocket server)
├── server/
│   ├── app.js              ← Express app (shared by local + Vercel)
│   ├── db.js               ← libSQL client + schema
│   ├── auth.js · helpers.js · realtime.js
│   └── routes/             ← auth, boards(+lists), cards(+comments/checklists), notifications
├── public/                 ← Frontend (index.html, css/style.css, js/core.js, js/app.js)
├── scripts/seed.js         ← Demo data
├── .vscode/launch.json     ← Press F5 in VS Code
├── vercel.json · package.json · .env.example · .gitignore
```

---

## ▶️ Run it in Visual Studio Code
1. Install **Node.js 18+** from nodejs.org.
2. Unzip, then in VS Code: **File → Open Folder…** → choose `CodeAlpha_ProjectManagementTool`.
3. Open the terminal (**Ctrl + `**) and run:
   ```bash
   npm install
   npm run seed     # optional: demo users + boards (alice / bob / carol, password: password123)
   npm start        # → http://localhost:3000
   ```
   (or press **F5** to run with the debugger). The `.env` file is already included with safe local defaults – no database setup needed.
4. Open <http://localhost:3000>. To see **real-time** in action, open a second browser window (or a private window), log in as another user, open the same board and change something.

## 🚀 Deploy on Vercel
> **Why Turso?** Vercel runs your API as short-lived serverless functions: it cannot keep a database file or a WebSocket connection open. So in production the app uses a free **Turso** cloud database, and the browser automatically switches from WebSockets to **auto-sync (polling every 3 s)**. Same code, same features – the live pill on the board shows *Live* (WebSocket) or *Auto-sync* (Vercel).

### 1) Create a free Turso database
Sign up at <https://turso.tech>, create a database (e.g. `taskly`), then copy its **URL** (`libsql://…`) and create an **auth token**.
With the Turso CLI this is:
```bash
turso db create taskly
turso db show taskly --url
turso db tokens create taskly
```

### 2) Push to GitHub
Create a repository named exactly **`CodeAlpha_ProjectManagementTool`**, then:
```bash
git init
git add .
git commit -m "Taskly - CodeAlpha Task 3"
git branch -M main
git remote add origin https://github.com/<your-username>/CodeAlpha_ProjectManagementTool.git
git push -u origin main
```
(`.env` and `local.db` are git-ignored, so no secrets are uploaded.)

### 3) Import into Vercel
1. <https://vercel.com/new> → import the GitHub repo. Framework preset: **Other** (leave build settings empty).
2. Add **Environment Variables**:
   | Name | Value |
   |---|---|
   | `JWT_SECRET` | any long random string |
   | `TURSO_DATABASE_URL` | `libsql://your-db.turso.io` |
   | `TURSO_AUTH_TOKEN` | the token from step 1 |
3. Click **Deploy**. Tables are created automatically on the first request.
4. *(Optional)* Add demo data to the cloud DB: put the two Turso values in your local `.env` and run `npm run seed`.

---

## 🔌 REST API (all routes except register/login need `Authorization: Bearer <token>`)
| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/auth/register` · `/api/auth/login` | Create account / log in |
| GET · PUT | `/api/auth/me` | Current user / update profile |
| GET | `/api/dashboard` | My boards, my tasks, stats |
| POST | `/api/boards` | Create board |
| GET · PUT · DELETE | `/api/boards/:id` | Board snapshot / edit / delete |
| POST · DELETE | `/api/boards/:id/members[/:userId]` | Invite / remove / leave |
| GET | `/api/boards/:id/events?after=` | Change feed (polling fallback) |
| POST · PUT · DELETE | `/api/boards/:id/lists`, `/api/boards/:id/lists-order`, `/api/lists/:id` | Lists |
| PUT | `/api/labels/:id` | Edit a board label |
| POST | `/api/lists/:id/cards` | Create card |
| GET · PUT · DELETE | `/api/cards/:id` | Card detail / update / delete |
| POST | `/api/cards/:id/move` | Move card (list + position) |
| PUT | `/api/cards/:id/assignees` · `/labels` | Assign members / set labels |
| POST | `/api/cards/:id/checklist` · PUT/DELETE `/api/checklist/:id` | Checklist |
| POST | `/api/cards/:id/comments` · DELETE `/api/comments/:id` | Comments |
| GET · POST | `/api/notifications`, `/unread-count`, `/read-all`, `/:id/read` | Notifications |
| WS | `/ws?token=` | Live events, presence & notifications (local/Node hosting) |

## 🗄 Database
`users` · `boards` · `board_members` · `lists` · `cards` · `labels` · `card_labels` · `card_assignees` · `checklist_items` · `comments` · `activity` · `notifications` · `events`

## 📤 CodeAlpha submission checklist
- [ ] GitHub repo named `CodeAlpha_ProjectManagementTool` with this code
- [ ] LinkedIn video: register two users → create a board → invite → drag cards, comment, @mention, watch it update live in the other window → show the notification bell
- [ ] LinkedIn post tagging **@CodeAlpha** with the repo (and live Vercel) link
- [ ] Submit through the form shared in your WhatsApp group
