# Krikbuzz Live

A full-stack, real-time cricket match centre featuring an always-live match simulator, native WebSocket broadcasting with race-free missed-ball replay, over-by-over predictions & leaderboard, rate-limited AI-moderated fan chat, asynchronous Gemini commentary, and a database-grounded **Ask the Match** assistant.

## Features

- **Authentication & RBAC (M1)**: Signup/login with `bcryptjs` password hashing, JWT authentication, Zod validation, fan-only public signup, securely seeded admin role, and protected admin endpoints.
- **Always-Live Demo Simulator**: Independent backend simulator for match ID `demo` generating realistic deliveries every ~2.5s (singles, doubles, triples, 4s, 6s, dots, wides, no-balls, byes, leg-byes, wickets) with innings transitions and continuous looping.
- **Accurate Live Scoreboard (M2)**: Derived directly from PostgreSQL `balls` rows (legal balls vs extras, overs formatted as `3.0` / `3.2`, CRR, RRR, batter/bowler stats, Recharts visualizations).
- **Native WebSocket Real-Time & Replay (M3)**: Standard `ws` endpoint at `/ws?matchId=<id>&since=<seq>` using a **buffering subscriber** pattern to guarantee ordered, deduplicated replay with zero missed deliveries during reconnects.
- **Predictions & Leaderboard (M4)**: Predict `0-5`, `6-10`, or `11+` runs before an over begins. Transactional, idempotent scoring awards `10` (exact), `3` (adjacent), or `0` points and broadcasts live leaderboard updates.
- **Fan Chat & AI Moderation (M5)**: Persistent match chat with server-side rate limiting (**5 messages / 10s / user**), deterministic rule prefilter + Gemini moderation, and strict `HTTP 422` rejection for blocked content.
- **AI Ball-by-Ball Commentary (M6a)**: Asynchronous background worker generates one-line fact-only commentary using `@google/genai` without blocking ball persistence or WebSocket delivery. Includes deterministic fallback.
- **Grounded Ask the Match AI (M6b)**: Controlled intent classification + parameterized DB queries + numeric claim validation against retrieved facts. Refuses unsupported questions cleanly.
- **Admin Dashboard**: Role-protected console showing live WebSocket clients, commentary queue, Redis status, registered users, chat moderation logs, and simulator controls (`start`, `stop`, `restart`, `step`).
- **Real-World Matches (CricketData.org / CricAPI v1)**: Separate integration via `cricketApiService.js` and `realMatchSyncService.js` with Demo/Real selector in the UI, TTL caching (`60s`), quota tracking, deduplicated delivery storage (`external_ball_key`), and zero fake balls on real matches.

## Technology Stack

- **Frontend**: React 18, Vite, Tailwind CSS, React Router DOM, Axios, Recharts, Lucide React, React Hot Toast, Native Browser WebSocket API
- **Backend**: Node.js (ES Modules), Express, `ws`, PostgreSQL (`pg`), `bcryptjs`, `jsonwebtoken`, Zod, Helmet, `express-rate-limit`, CORS, `dotenv`, optional Redis (`ioredis`)
- **AI**: Google Gemini via official `@google/genai` SDK (backend-only; keys never exposed to frontend)
- **Testing**: Jest, Supertest, `pg-mem`, Vitest, React Testing Library

## Project Structure

```text
krikbuzz-live/
├── backend/
│   ├── migrations/              # SQL schema migrations + runner
│   ├── seeds/                   # Idempotent seed (demo match + admin user)
│   ├── src/
│   │   ├── ai/                  # Gemini client, commentary, moderation, grounded Q&A
│   │   ├── config/              # Environment loader & validation
│   │   ├── controllers/         # HTTP request handlers
│   │   ├── database/            # pg connection pool & transactions
│   │   ├── middleware/          # JWT auth & role authorization
│   │   ├── repositories/        # Parameterized SQL data access layer
│   │   ├── routes/              # Exact API contract routes
│   │   ├── services/            # Pure score calculator & prediction engine
│   │   ├── simulator/           # Independent always-live cricket simulator
│   │   ├── utils/               # AppError, asyncHandler, sliding-window rate limiter
│   │   ├── validators/          # Zod schemas
│   │   ├── websocket/           # Native ws hub (buffering replay) + optional Redis bus
│   │   ├── workers/             # Async AI commentary queue worker
│   │   ├── app.js               # Express app factory
│   │   └── server.js            # HTTP + WS server bootstrap & graceful shutdown
│   ├── tests/                   # Jest + Supertest + 50-client WS integration tests
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── components/          # common, scoreboard, commentary, predictions, leaderboard, chat, assistant
│   │   ├── context/             # AuthContext (JWT session + WS ticket helper)
│   │   ├── pages/               # Home, MatchCentre, Login, Signup, Profile, AdminDashboard
│   │   ├── services/            # Axios client & URL helpers
│   │   ├── utils/               # Formatting & badge helpers
│   │   └── websocket/           # Native WS client with reconnect + replay + dedup
│   ├── vercel.json
│   └── .env.example
├── ARCHITECTURE.md              # Architecture & Mermaid diagrams
├── render.yaml                  # Render backend deployment blueprint
└── package.json
```

## Quick Start

### 1. Install Dependencies

```bash
npm run install:all
```

### 2. Configure Environment Variables

Copy both example files and fill in your credentials:

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

Key backend variables (`backend/.env`):
- `DATABASE_URL` — PostgreSQL connection string (local PostgreSQL or Neon)
- `JWT_SECRET` — Strong random secret (at least 32 chars in production)
- `ADMIN_EMAIL` / `ADMIN_PASSWORD` — Admin credentials created by `npm run db:seed`
- `GEMINI_API_KEY` — Optional in local dev (deterministic fallbacks activate if unset)
- `CRICKET_API_KEY` — Optional CricketData.org API key (backend-only; enables **Real Matches** tab)
- `CRICKET_CACHE_TTL_MS` / `CRICKET_SYNC_INTERVAL_MS` — Defaults `60000` ms to respect free-tier quotas (100 hits/day)
- `REDIS_URL` — Optional Upstash Redis URL for multi-instance WebSocket scaling
- `SIMULATOR_INTERVAL_MS` — Delivery cadence (default `2500` ms)

### 3. Database Setup (PostgreSQL)

Create a database named `krikbuzz_live` (or use your Neon connection string), then run:

```bash
npm run db:migrate
npm run db:seed
```

### 4. Start Backend & Frontend

```bash
# Terminal 1 (backend + WS + always-live simulator)
npm run dev:backend

# Terminal 2 (frontend)
npm run dev:frontend
```

Open `http://localhost:5173`.

## API Contract

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/api/health` | Public | Returns `{ "status": "ok" }` |
| `POST` | `/api/auth/signup` | Public | Registers a `fan` user |
| `POST` | `/api/auth/login` | Public | Authenticates and returns JWT |
| `GET` | `/api/auth/me` | Bearer | Current user profile |
| `POST` | `/api/ws-ticket` | Bearer | Short-lived single-use WS ticket |
| `GET` | `/api/matches` | Public | Lists matches with live scoreboards |
| `GET` | `/api/matches/:id` | Public | Full match scoreboard & stats |
| `GET` | `/api/matches/:id/balls?since=<seq>` | Public | Returns `{ "balls": [] }` after `seq` |
| `GET` | `/api/matches/:id/leaderboard` | Public | Ranked prediction leaderboard |
| `POST` | `/api/matches/:id/predictions` | Bearer | Submit prediction (`0-5`, `6-10`, `11+`) |
| `GET` | `/api/matches/:id/predictions/me` | Bearer | Current user's predictions |
| `GET` | `/api/matches/:id/chat` | Public | Approved chat history |
| `POST` | `/api/matches/:id/chat` | Bearer | Post message (5/10s limit, 422 if blocked) |
| `POST` | `/api/matches/:id/ask` | Public | Grounded Ask the Match AI |
| `POST` | `/api/matches/:id/simulate` | Admin | Control simulator (`step`/`start`/`stop`/`restart`/`status`) |
| `GET` | `/api/admin/overview` | Admin | Admin monitoring dashboard data |
| `GET` | `/api/real/status` | Public | CricketData.org config & quota metadata (never exposes key) |
| `GET` | `/api/real/matches` | Public | Cached live/current matches from CricketData.org |
| `GET` | `/api/real/matches/:externalId` | Public | Normalized real match info |
| `GET` | `/api/real/matches/:externalId/scorecard` | Public | Normalized real match scorecard |
| `GET` | `/api/real/matches/:externalId/bbb` | Public | Real ball-by-ball deliveries (when supported by plan) |
| `POST` | `/api/real/matches/:externalId/import` | Public | Persist real match & new deduplicated deliveries under `real_<id>` |
| `POST` | `/api/real/matches/:externalId/sync` | Public | Quota-respectful manual sync & WS broadcast |
| `POST` | `/api/real/matches/:externalId/auto-sync` | Admin | Start/stop background polling (`>= 15000ms`) |
| `WS` | `/ws?matchId=<id>&since=<seq>` | Public / Ticket | Native WebSocket live feed + replay |

## Running Tests

```bash
# Backend tests (Jest + Supertest + pg-mem + 50-client WS test)
npm run test:backend

# Frontend tests (Vitest + React Testing Library)
npm run test:frontend

# Frontend production build check
npm run build:frontend

# End-to-end smoke test against a running local or deployed backend URL
npm run smoke -- http://localhost:5000
```

## Live Deployment Links

- **Frontend (Vercel)**: https://krikbuzz-pi-jet.vercel.app
- **Backend (Render)**: https://krikbuzz-mmwz.onrender.com
- **Health Check**: https://krikbuzz-mmwz.onrender.com/api/health
- **WebSocket**: `wss://krikbuzz-mmwz.onrender.com/ws?matchId=demo&since=0`

## Demo Credentials (Development Seed)

- **Admin**: Configured via `ADMIN_EMAIL` / `ADMIN_PASSWORD` in `backend/.env` (default in dev seed only: `admin@krikbuzz.live` / `Admin@12345`). Change before production deployment.
- **Fan**: Sign up directly at `/signup`.

## Deployment

### Database (Neon PostgreSQL)
1. Create a Neon project and copy the pooled PostgreSQL connection string.
2. Set `DATABASE_URL` and `DB_SSL=true` in your backend environment.

### Backend (Render / Railway)
1. Deploy the `backend/` service using the provided `render.yaml` (must be a **persistent** Node service, not serverless, so WebSocket connections and the continuous simulator stay alive).
2. Configure `DATABASE_URL`, `JWT_SECRET`, `CORS_ORIGIN` (your Vercel URL), `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and optional `GEMINI_API_KEY` / `REDIS_URL`.
3. Verify `GET /api/health` returns `{ "status": "ok" }`.

### Frontend (Vercel)
1. Import the repository into Vercel with Root Directory set to `frontend`.
2. `frontend/vercel.json` handles SPA rewrites automatically.
3. Set `VITE_API_URL` to your deployed backend HTTPS URL (`VITE_WS_URL` derives `wss://.../ws` automatically).

## AI Usage Log

- **Commentary (`@google/genai`)**: One-line delivery commentary from structured ball JSON only, executed asynchronously via worker queue.
- **Chat Moderation (`@google/genai`)**: Contextual classification after deterministic rule prefilter; safe fallback preserves abuse blocking even without API access.
- **Ask the Match (`@google/genai`)**: Natural-language phrasing over controlled DB-retrieved facts with numeric grounding validation and explicit refusal for unsupported questions.

## Known Limitations

- The live simulator runs in-process on the backend instance; multi-instance production deployments should designate a single leader/worker process for simulation to avoid duplicate ticks.
- Chat rate limiting defaults to an in-memory sliding window per user; swap to Redis for strict cross-instance enforcement at >1 instance.
- Without a `GEMINI_API_KEY`, AI features operate using deterministic fallbacks and the rule-based moderation prefilter.
