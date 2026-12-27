# Krikbuzz Live

A real-time cricket match centre with AI, built for the Acciojob INDIA AI OPEN Full Stack Developer Challenge.

## Tech Stack

- **Frontend**: React, Vite, React Router (JavaScript ES Modules)
- **Backend**: Node.js, Express, native WebSocket (`ws`) on a single HTTP server
- **Validation & Security**: Zod, Helmet, CORS

## Monorepo Structure

```text
krikbuzz-live/
├── client/          # React + Vite frontend
├── server/          # Express + ws backend
├── scripts/         # Setup and operational scripts
├── docs/            # Architecture and implementation plan
├── package.json     # npm workspaces & root scripts
├── .env.example     # Environment variable template
└── AGENTS.md        # Project development rules
```

## Getting Started

1. Copy `.env.example` to `.env` and adjust values if needed:
   ```bash
   cp .env.example .env
   ```
2. Install all workspace dependencies from the repository root:
   ```bash
   npm install
   ```
3. Run both backend and frontend in development mode:
   ```bash
   npm run dev
   ```
   - Backend API: `http://localhost:4000` (`GET /api/health`)
   - WebSocket endpoint: `ws://localhost:4000/ws?matchId=demo&since=0`
   - Frontend dev server: `http://localhost:5173` (proxies `/api` and `/ws` to backend)

## Available Scripts

- `npm run dev` — Start Express server, React client, simulator worker, and outbox worker concurrently
- `npm run dev:server` — Start backend with file watch
- `npm run dev:client` — Start Vite frontend dev server
- `npm run dev:simulator` — Start simulator worker with file watch
- `npm run dev:outbox` — Start outbox dispatcher worker with file watch
- `npm run dev:ai` — Start AI commentary worker with file watch
- `npm run simulator` — Run simulator worker (production mode)
- `npm run outbox` — Run outbox dispatcher worker (production mode)
- `npm run worker:ai` — Run AI commentary worker (production mode)
- `npm run infra:up` — Start PostgreSQL 17 and Redis 7 containers
- `npm run infra:down` — Stop infrastructure containers without deleting volumes
- `npm run test:outbox` — Run outbox reliability & Redis recovery tests
- `npm run test:websocket` — Run WebSocket contract, replay & race tests
- `npm run test:realtime` — Run multi-instance Redis fan-out & 50-client benchmark
- `npm run test:predictions` — Run over prediction, locking, scoring & leaderboard tests
- `npm run test:chat` — Run chat moderation, Redis Lua rate-limit & realtime chat tests
- `npm run test:chat:live` — Run live Gemini API moderation test (requires `GEMINI_API_KEY`)
- `npm run test:ai` — Run AI commentary & Ask the Match unit/integration tests
- `npm run test:ai:live` — Run live Gemini commentary & Ask the Match integration tests
- `npm run test:frontend` — Run React frontend unit & component tests (Vitest + RTL)
- `npm run build` — Build frontend for production
- `npm run test` — Run Phase 1 HTTP & WebSocket unit tests
- `npm run test:cricket` — Run pure cricket engine unit tests
- `npm run test:smoke` — Run Phase 1 end-to-end smoke test
- `npm run test:db` — Run PostgreSQL & Prisma integration tests
- `npm run test:auth` — Run authentication, JWT & RBAC integration tests
- `npm run test:simulator` — Run simulator & atomic ball persistence integration tests
- `npm run test:matches` — Run matches, balls & simulation API contract tests
- `npm run admin:create` — Securely bootstrap an `ADMIN` account from env vars
- `npm run db:up` — Start local PostgreSQL 17 container (`docker compose`)
- `npm run db:down` — Stop local PostgreSQL container (preserves volume)
- `npm run db:validate` — Validate Prisma schema
- `npm run db:generate` — Generate Prisma Client into `server/src/generated/prisma`
- `npm run db:migrate:dev` — Run Prisma migrations in development
- `npm run db:migrate:deploy` — Apply pending migrations
- `npm run db:seed` — Idempotently seed `"demo"` match, teams, players, and initial over
- `npm run db:verify` — Run automated Phase 2 database verification (`scripts/phase2-smoke.mjs`)

## Database Setup (PostgreSQL 17 + Prisma 7)

See [docs/DATABASE.md](docs/DATABASE.md) for the full data model, constraints, and Neon production connection details.

```bash
npm run db:up
npm run db:generate
npm run db:migrate:deploy
npm run db:seed
npm run db:verify
```

## Authentication & Roles

See [docs/AUTHENTICATION.md](docs/AUTHENTICATION.md) for the full security design.

- `POST /api/auth/signup` — Register a `fan` account (`{ email, password, name }`), returns `{ token, user }`
- `POST /api/auth/login` — Authenticate (`{ email, password }`), returns `{ token, user }`
- `GET /api/auth/me` — Return current authenticated user (`Authorization: Bearer <token>`)
- **Admin Bootstrap**: Set `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `ADMIN_NAME` in `.env` and run `npm run admin:create` (never creates admins on normal startup or silently promotes `fan` accounts).

## Cricket Engine & Live Simulator

See [docs/CRICKET_ENGINE.md](docs/CRICKET_ENGINE.md) and [docs/SIMULATOR.md](docs/SIMULATOR.md).

- `GET /api/matches` — List matches with DB-derived score, wickets, overs, and run rate
- `GET /api/matches/:id/balls?since=0` — Return all persisted balls with `seq > since` ordered `seq ASC`
- `POST /api/matches/:id/simulate` — `ADMIN`-only endpoint accepting `{ "action": "pause" | "resume" }`

## Realtime WebSocket Hub & Redis Pub/Sub

See [docs/REALTIME_ARCHITECTURE.md](docs/REALTIME_ARCHITECTURE.md) for the replay barrier, outbox ordering, and multi-instance fan-out design.

- **WebSocket URL**: `ws://localhost:4000/ws?matchId=demo&since=0`
- **Reconnection**: Client service ([websocket.service.js](client/src/services/websocket.service.js)) persists `krikbuzz:lastSeq:<matchId>`, reconnects with exponential backoff + jitter, and recovers any sequence gaps via `GET /api/matches/:id/balls?since=<lastSeq>`.

## Over Predictions & Live Leaderboard

See [docs/PREDICTIONS.md](docs/PREDICTIONS.md) for atomic locking, bucket scoring, and `VOID` handling.

- `POST /api/matches/:id/predictions` — `FAN`-only endpoint to predict runs (`"0-5"`, `"6-10"`, `"11+"`) for an `OPEN` over
- `GET /api/matches/:id/leaderboard` — Public live leaderboard aggregated from `SCORED` predictions

## Realtime Fan Chat & Gemini AI Moderation

See [docs/CHAT_ARCHITECTURE.md](docs/CHAT_ARCHITECTURE.md) for the Redis Lua rate limiter, Gemini structured moderation, and chat outbox design.

- `POST /api/matches/:id/chat` — Authenticated endpoint (`{ text }`), rate-limited (`5` per `10s` per user) and moderated by Gemini (`422` if blocked, `503` fail-closed if AI/Redis unavailable)
- `GET /api/matches/:id/chat?cursor=<seq>&limit=50` — Public paginated chat history in chronological order

## AI Match Intelligence (Commentary & Ask the Match)

See [docs/AI_ARCHITECTURE.md](docs/AI_ARCHITECTURE.md) and [AI_USAGE.md](AI_USAGE.md).

- `GET /api/matches/:id/commentary?since=0` — Ball-by-ball AI commentary status & text ordered by `seq ASC`
- `POST /api/matches/:id/ask` — Grounded match Q&A (`{ "question": "..." }` → `{ "answer": "..." }`) backed by PostgreSQL facts

## Self-Hosted Demo Deployment & Verification

Krikbuzz Live is configured for zero-cost self-hosted operation (`npm run build && npm run selfhost` using `.env.selfhost`) on a single origin:

- **Runtime**: Single Node.js `v22.24.0` process ([scripts/selfhost.mjs](scripts/selfhost.mjs)) serving `client/dist`, Express `/api`, WebSocket `/ws`, Outbox dispatcher, AI commentary worker, and the `demo` simulator on `127.0.0.1:4000`.
- **Infrastructure**: Local Docker PostgreSQL 17 (`127.0.0.1:5432`), Redis 7 (`127.0.0.1:6379`), and local Ollama (`127.0.0.1:11434`, `qwen2.5:3b-instruct-q4_K_M`), all bound exclusively to loopback.
- **Public Exposure**: Exposed temporarily via `cloudflared` Quick Tunnel (`cloudflared tunnel --url http://127.0.0.1:4000`). Quick Tunnel URLs are ephemeral and depend on host uptime (not deployed to Render).
- **Verified Performance (Honest Summary)**:
  - **Local 15-min 50-client benchmark (`322` balls)**: Simulator max interval `2880 ms` (`<= 3000 ms`), live WS `p50: 51 ms`, `p95: 80 ms`, `p99: 94 ms`, `max: 126 ms` (`0` missing/duplicates/out-of-order), `322/322` `GENERATED` commentary, moderation `28/28`, Ask the Match `17/17`.
  - **Public Quick Tunnel 15-min 50-client test (`15,590` samples)**: `p50: 202 ms`, `p95: 255 ms`, `p99: 313 ms`, `0` missing/duplicates/out-of-order, `0` drops. However, `51 / 15,590` (`0.33%`) samples exceeded `1000 ms` (`max: 2516 ms`), and a simultaneous side-by-side diagnostic (`task-1843`) confirmed local loopback stayed `<= 187 ms` (`p50: 59 ms`) while public clients saw synchronized HTTP/2 tunnel/Wi-Fi WAN stalls. Accordingly, the strict `<= 1000 ms` maximum latency target is verified locally, **not** claimed over the public Quick Tunnel.
