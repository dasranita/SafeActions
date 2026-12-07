# Safe Actions: HireTrack part 03

> **03 Safe actions:** the chatbot can make simple updates, but only what the user may change, and only after they approve it.

This project does just that one thing, kept small enough to read in one sitting:

- You ask the chatbot for a change (*"move Rahul to offer"*).
- The chatbot **proposes** it and shows a card with **Approve** / **Reject**. **Nothing changes yet.**
- **Approve** applies it, but only after the **server checks again** that *you* are allowed to make it.
- If you aren't allowed (wrong role, someone else's candidate, an invalid stage jump), the chatbot says so and no card is created.

![screenshot](docs/screenshot.png)

**Stack:** React (Vite) · Node/Express · SQLite (built into Node, no install) · any OpenAI-compatible LLM with tool calling (Groq / OpenAI). With **no API key**, a built-in **demo mode** runs the same flow using simple commands.

---

## Run it in VS Code

**You need:** [Node.js 22.13 or newer](https://nodejs.org) (check with `node -v`) and VS Code.

1. **Open the folder:** VS Code → *File → Open Folder…* → select `safe-actions`.
2. **Open a terminal:** *Terminal → New Terminal* (Ctrl + `).
3. **Install:**
   ```bash
   npm install
   ```
4. **(Optional) add an LLM key.** Without one, it runs in demo mode.
   ```bash
   # Windows PowerShell:  copy server\.env.example server\.env
   # macOS / Linux:       cp server/.env.example server/.env
   ```
   Open `server/.env` and set `LLM_API_KEY=gsk_...`. You can get a free key at https://console.groq.com/keys. The default model is `openai/gpt-oss-120b`.
5. **Start:**
   ```bash
   npm run dev
   ```
   Open **http://localhost:5173**.

Or use the **Run and Debug** panel (Ctrl+Shift+D) → **"Run app (API + web)"** → F5. You can also pick **"Debug API server"** to stop at breakpoints in `server/src`, or **"Run tests"**.

| Command | What it does |
|---|---|
| `npm run dev` | API on :4000 + web app on :5173 (auto-reloads) |
| `npm test` | 13 tests, no key needed |
| `npm run seed` | Reset the database to the demo data |
| `npm start` | Build the web app and serve everything on http://localhost:4000 |

## Try it

Use the **Signed in as** switcher (top right):

| As | Ask | What happens |
|---|---|---|
| **Ravi (Recruiter)**, owns Backend & Frontend | `Move Rahul to offer — cleared manager round` | Card appears → **Approve** → Rahul moves to *offer*, logged as `via assistant` |
| Ravi | `Mark Ananya as hired` | Refused: only an admin can hire. **No card.** |
| Ravi | `Add note to Sneha: call back Monday` | Refused: Sneha is on Meera's job |
| Ravi | `Move Faiz to offer` | Refused: *applied* can only go to *screening* |
| Ravi | `Add note to Priya: strong in Node` → **Reject** | Nothing changes |
| **Asha (Admin)** | `Mark Ananya as hired` | Card → Approve → hired |
| **Vik (Viewer)** | anything | Refused: read only |

In demo mode the chatbot understands: `move X to <stage>`, `mark X as <stage>`, `hire / reject X`, `add note to X: …`, `set notice of X to N`, `set salary of X to N lpa`, `set location of X to …`, and `list candidates`.

---

## How it works

```
"Move Rahul to offer"
   │
   ▼  agent.js: model picks tools
find_candidates({q:"Rahul"})                    → id 2, stage interview
propose_stage_change({candidate_id:2, to_stage:"offer"})
   │  tools.js
   ├─ allowed? (permissions.js)   no → error to model → "I can't do that: …" (no card)
   ├─ valid stage move? (stages.js) no → error to model
   └─ yes → INSERT pending_actions (status = pending)      ← candidate NOT touched
   ▼
UI card: "Move Rahul Verma (#2) interview → offer"  [Approve] [Reject]
   │  Approve → POST /api/actions/:id/confirm   (actions.js)
   ├─ same user who asked?  still pending?
   └─ moveStage() / updateCandidate()  (services.js)
         └─ permission + stage checks AGAIN → update → stage_history(via=assistant) + audit_log
```

## Files

```
safe-actions/
├─ server/
│  ├─ src/
│  │  ├─ permissions.js     ★ who may change what (admin / recruiter-owns-job / viewer)
│  │  ├─ actions.js         ★ approve / reject: re-checks permissions, records failures
│  │  ├─ agent/tools.js     ★ propose_* tools: only save a pending action, never edit data
│  │  ├─ agent/agent.js       tool-calling loop + system prompt
│  │  ├─ agent/llm.js         OpenAI-compatible client (plain fetch)
│  │  ├─ agent/demoLlm.js     rule-based stand-in when there's no API key
│  │  ├─ services.js          moveStage() / updateCandidate(): the ONLY ways data changes
│  │  ├─ stages.js            allowed stage moves
│  │  ├─ db.js                SQLite schema (pending_actions, audit_log, …)
│  │  ├─ seed.js              demo users, jobs, candidates
│  │  ├─ app.js               REST routes
│  │  └─ index.js             starts the server, loads server/.env
│  ├─ test/safeActions.test.js
│  └─ .env.example
├─ client/src/
│  ├─ App.jsx              user switcher, candidates (with "you can…"), proposals, audit log
│  ├─ Chat.jsx             chat + Approve / Reject card
│  ├─ api.js, styles.css, main.jsx
├─ .vscode/launch.json     Run / Debug / Test configs
└─ scripts/dev.js          runs API + web together
```

### API

| Method | Route | |
|---|---|---|
| `POST` | `/api/chat` | `{message, history}` → `{answer, actions[], trace[]}` |
| `GET` | `/api/actions` | your proposals |
| `POST` | `/api/actions/:id/confirm` | approve (re-checks permissions) |
| `POST` | `/api/actions/:id/reject` | reject |
| `GET` | `/api/candidates` | candidates + `can_edit` / `next_stages` for you |
| `POST` | `/api/candidates/:id/stage` · `PATCH /api/candidates/:id` | direct edits, same rules |
| `GET` | `/api/audit` | last 30 changes |

## Decisions

- **Propose ≠ apply.** The chatbot has no tool that writes candidate data. Its tools can only add a row to `pending_actions`. Even a confused or prompt-injected model can't change anything by itself.
- **Checked twice.** The check at proposal time lets the bot explain a "no" immediately. The check at approval time is the real one, because roles, job owners or stages can change in between. If it fails then, the action is stored as `failed` with the reason.
- **One code path.** Approved actions call the same `moveStage()` / `updateCandidate()` as the normal API, so there are no special chatbot permissions to drift out of sync.
- **Only the requester approves**, and only once (`409` if it's already decided).
- **Everything is traceable:** the stage history records `via: assistant`, and every approve and reject goes to `audit_log`.
- **Demo auth.** The user switcher sends `X-User-Id`. A real app would use sessions or JWT. Only how the user is identified would change, because every check is already on the server.

## Tests

`npm test` runs 13 tests with a scripted fake model:

- a proposal changes nothing until approved; a rejected one never applies; an action can't be approved twice
- recruiters can't touch other recruiters' candidates and can't hire; viewers can't propose; invalid stage jumps are refused
- a permission removed before approval is caught; a stage changed in the meantime fails safely
- only the requester can confirm; the direct routes enforce the same rules; demo mode runs the full flow
