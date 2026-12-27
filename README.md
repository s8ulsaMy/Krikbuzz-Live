# Krikbuzz Live

**Krikbuzz Live** is a real-time, AI-powered cricket match centre built for the **Acciojob INDIA AI OPEN Full Stack Developer Challenge**. It pairs a continuous ball-by-ball cricket simulator and native WebSocket hub with PostgreSQL durability, Redis Pub/Sub fan-out, over-based fan predictions, moderated realtime chat, AI ball-by-ball commentary, and a grounded **Ask the Match** Q&A assistant.

## Live Demo

- **Public Demo**: https://cooking-header-follow-acting.trycloudflare.com *(temporary Cloudflare Quick Tunnel backed by the self-hosted Mac runtime; URLs are ephemeral and depend on host uptime)*
- **GitHub Repository**: https://github.com/s8ulsaMy/Krikbuzz-Live

## Video Walkthrough

> **Coming Soon**: A complete video walkthrough of Krikbuzz Live will be added here shortly.
>
> *(Maintainer note: Replace this placeholder with a direct link to the walkthrough video hosted in this repository or in a GitHub Release.)*

## Project Screenshots

All screenshots below are real captures from the running application (`1440×900` desktop and `390×844` mobile).

### Live Match Centre (Desktop & Mobile)

| Desktop (`1440×900`) | Mobile (`390×844`) |
| --- | --- |
| ![Krikbuzz Live Match Centre Desktop](docs/screenshots/live-match-desktop.png) | ![Krikbuzz Live Match Centre Mobile](docs/screenshots/live-match-mobile.png) |

### Ball-by-Ball Feed & AI Commentary

![Ball-by-Ball Live Feed and AI Commentary](docs/screenshots/ball-by-ball.png)

### Over Predictions & Live Leaderboard

| Over Predictions | Live Leaderboard |
| --- | --- |
| ![Over Predictions](docs/screenshots/predictions.png) | ![Live Leaderboard](docs/screenshots/leaderboard.png) |

### Realtime Fan Chat & Grounded Ask the Match

| Fan Chat (AI Moderated) | Ask the Match (Grounded Q&A) |
| --- | --- |
| ![Moderated Fan Chat](docs/screenshots/fan-chat.png) | ![Ask the Match](docs/screenshots/ask-the-match.png) |

### Authentication & Admin Controls

| Login | Signup | Admin Simulator Controls |
| --- | --- | --- |
| ![Login](docs/screenshots/login.png) | ![Signup](docs/screenshots/signup.png) | ![Admin Dashboard](docs/screenshots/admin-dashboard.png) |

## Features

- **Always-Live Cricket Simulator (`demo`)**: Generates and persists deliveries continuously with a `200 ms` scheduling safety margin (`~2800 ms` target, `<= 3000 ms` cadence) using PostgreSQL advisory locks and atomic `Match.lastBallSeq` sequencing.
- **Native WebSocket Realtime & Replay**: `/ws?matchId=<id>&since=<seq>` replays every missed delivery in ascending `seq` order before seamlessly switching to live broadcasts, backed by a transactional outbox and Redis Pub/Sub.
- **Over Predictions & Live Leaderboard**: Authenticated `FAN` users predict upcoming `OPEN` overs (`"0-5"`, `"6-10"`, `"11+"`). Predictions lock atomically when the over starts and score automatically (`10` exact, `3` adjacent, `0` miss) upon over completion.
- **Moderated Realtime Fan Chat**: Authenticated chat rate-limited to `5` messages per `10` seconds per user via Redis Lua, with fail-closed AI moderation (`422` for blocked content, `503` if AI/Redis is unavailable).
- **AI Match Intelligence**: Non-blocking AI commentary worker generates one grounded commentary line per persisted ball; **Ask the Match** answers natural-language match questions strictly from PostgreSQL facts and refuses unsupported queries.
- **Authentication & Role-Based Access Control**: `bcryptjs` password hashing, Bearer JWT authentication, and server-side `FAN` / `ADMIN` RBAC protecting admin simulation controls (`POST /api/matches/:id/simulate`).

## Architecture Overview

```text
Browser (React + Vite SPA)
   │  HTTPS REST (/api/*) + WSS (/ws?matchId=demo&since=<seq>)
   ▼
Single HTTP Server (Express + native ws)
   ├── PostgreSQL 17 + Prisma 7 (Authoritative state, OutboxEvent, Commentary)
   ├── Redis 7 (Pub/Sub multi-instance fan-out + Lua chat rate limiting)
   ├── Simulator Worker (PostgreSQL advisory lock, atomic ball + outbox tx)
   ├── Outbox Dispatcher (Advisory lock, reliable Redis Pub/Sub publication)
   └── AI Commentary Worker + Moderation / Ask the Match (Gemini API or local Ollama)
```

- **Database**: [docs/DATABASE.md](docs/DATABASE.md)
- **Authentication**: [docs/AUTHENTICATION.md](docs/AUTHENTICATION.md)
- **Cricket Engine & Simulator**: [docs/CRICKET_ENGINE.md](docs/CRICKET_ENGINE.md), [docs/SIMULATOR.md](docs/SIMULATOR.md)
- **Realtime & Outbox**: [docs/REALTIME_ARCHITECTURE.md](docs/REALTIME_ARCHITECTURE.md)
- **Predictions & Chat**: [docs/PREDICTIONS.md](docs/PREDICTIONS.md), [docs/CHAT_ARCHITECTURE.md](docs/CHAT_ARCHITECTURE.md)
- **AI Intelligence**: [docs/AI_ARCHITECTURE.md](docs/AI_ARCHITECTURE.md), [AI_USAGE.md](AI_USAGE.md)
- **Deployment & Operations**: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md), [docs/PRODUCTION_OPERATIONS.md](docs/PRODUCTION_OPERATIONS.md)

## Tech Stack

- **Frontend**: React 19, Vite 6, React Router, Vitest + React Testing Library
- **Backend**: Node.js 22 (ESM), Express, native WebSocket (`ws`), Zod, Helmet, CORS
- **Data & Messaging**: PostgreSQL 17, Prisma ORM 7 (`@prisma/adapter-pg`), Redis 7
- **Security**: JWT (`jsonwebtoken`), `bcryptjs`
- **AI**: Google Gemini API (`@google/genai`) and local Ollama (`qwen2.5:3b-instruct-q4_K_M`)

## Local Installation & Setup

### Prerequisites
- Node.js `>= 22.0.0` (`.node-version` targets `v22.24.0`) and npm `>= 10.0.0`
- Docker Desktop (for local PostgreSQL 17 & Redis 7)
- Gemini API key **or** local [Ollama](https://ollama.com) with `qwen2.5:3b-instruct-q4_K_M`

### Setup Steps
1. **Install dependencies**:
   ```bash
   npm install
   ```
2. **Configure environment variables**:
   ```bash
   cp .env.example .env
   ```
   Update `.env` with your PostgreSQL credentials, a strong `JWT_SECRET` (minimum 32 characters), and either `AI_PROVIDER=gemini` (`GEMINI_API_KEY`) or `AI_PROVIDER=ollama` (`OLLAMA_BASE_URL`, `OLLAMA_MODEL`).
3. **Start PostgreSQL 17 & Redis 7**:
   ```bash
   npm run infra:up
   ```
4. **Generate Prisma client, apply migrations, and seed `demo` match**:
   ```bash
   npm run db:generate
   npm run db:migrate:deploy
   npm run db:seed
   npm run db:verify
   ```
5. **Run in development mode** (backend on `4000`, Vite frontend on `5173` with `/api` & `/ws` proxy):
   ```bash
   npm run dev
   ```
6. **Run in single-origin self-hosted production mode**:
   ```bash
   npm run build
   npm run selfhost
   ```

## Environment Variables (`.env.example`)

See [.env.example](.env.example) for the complete template. Key groups:
- **Server**: `NODE_ENV`, `PORT`, `HOST`, `CORS_ORIGIN`, `SERVE_CLIENT_DIST`, `ALLOW_SAME_ORIGIN_CORS`
- **Database**: `POSTGRES_*`, `DATABASE_URL`, `DIRECT_URL`, `WORKER_DATABASE_URL`
- **Redis & Outbox**: `REDIS_URL`, `REDIS_ENABLED`, `OUTBOX_ENABLED`, `OUTBOX_POLL_INTERVAL_MS`, `OUTBOX_LOCK_KEY`
- **Auth & Admin Bootstrap**: `JWT_SECRET`, `JWT_EXPIRES_IN`, `JWT_ISSUER`, `JWT_AUDIENCE`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` (`npm run admin:create`)
- **AI**: `AI_PROVIDER` (`gemini` | `ollama`), `GEMINI_API_KEY`, `GEMINI_MODEL`, `OLLAMA_BASE_URL`, `OLLAMA_MODEL`
- **Simulator**: `SIMULATOR_ENABLED`, `SIMULATOR_INTERVAL_MS`, `SIMULATOR_MATCH_ID`

## API Overview

| Method & Path | Auth | Description |
| --- | --- | --- |
| `GET /api/health` | Public | Returns exact `{"status":"ok"}` |
| `GET /api/ready` | Public | Checks PostgreSQL and Redis readiness |
| `POST /api/auth/signup` | Public | Register a `fan` user (`{ name, email, password }`) |
| `POST /api/auth/login` | Public | Authenticate and receive Bearer JWT |
| `GET /api/auth/me` | Bearer JWT | Return current authenticated user |
| `GET /api/matches` | Public | List matches with DB-derived score, wickets, overs, run rate |
| `GET /api/matches/:id/scorecard` | Public | Detailed match scorecard |
| `GET /api/matches/:id/balls?since=0` | Public | Persisted deliveries with `seq > since` (`seq ASC`) |
| `POST /api/matches/:id/predictions` | `FAN` | Submit over prediction (`0-5`, `6-10`, `11+`) for `OPEN` over |
| `GET /api/matches/:id/leaderboard` | Public | Aggregated leaderboard from `SCORED` predictions |
| `GET /api/matches/:id/chat` | Public | Paginated persisted fan chat history |
| `POST /api/matches/:id/chat` | Bearer JWT | Rate-limited (`5/10s`), AI-moderated fan chat (`422` if blocked) |
| `GET /api/matches/:id/commentary?since=0` | Public | Ball-by-ball AI commentary (`seq ASC`) |
| `POST /api/matches/:id/ask` | Public | Grounded **Ask the Match** Q&A |
| `POST /api/matches/:id/simulate` | `ADMIN` | Pause or resume match simulation (`{ "action": "pause" \| "resume" }`) |
| `WS /ws?matchId=<id>&since=<seq>` | Public | Historical replay followed by live delivery & chat/commentary events |

## AI Implementation Details

- **Dual Provider Support**: [provider.factory.js](server/src/ai/provider.factory.js) supports Google Gemini (`gemini.provider.js`) and local Ollama (`ollama.provider.js`) behind a common structured JSON interface with Zod schema validation.
- **Non-Blocking Commentary**: [commentary.worker.js](server/src/ai/commentary/commentary.worker.js) claims `PENDING` rows asynchronously from PostgreSQL, enforces grounding/length rules against each ball's persisted data, and publishes `commentary.generated` via the outbox without ever delaying live ball delivery.
- **Fail-Closed Moderation**: Chat messages are validated by structured AI moderation before persistence; abusive messages return `422`, and unavailable AI/Redis returns `503`.
- **Grounded Ask the Match**: Queries persisted PostgreSQL match facts and rejects unsupported questions without fabricating statistics.

## Testing & Verification Results

### Essential Final Checks (Node `v22.24.0`, Local Docker PostgreSQL & Redis)
- `npm run build` — Vite production bundle built cleanly
- `npm run test:websocket` — `4/4` passed (replay, live race, contract, backpressure)
- `npm run test:realtime` — `2/2` passed (multi-instance Redis Pub/Sub fan-out, 50-client local benchmark `max: 213 ms`, `0` missing/duplicates/out-of-order)
- `npm run db:verify` — Passed (schema, 6 migrations, 11 tables, 10 enums, constraints, idempotent seed, rollback)
- `npm run test:db` — `8/8` passed (constraints, `CHECK` invariants, atomic rollback)

### Sustained 15-Minute Benchmarks
- **Local 15-min 50-client benchmark (`322` balls, Ollama Qwen 3B)**: Simulator `max: 2880 ms` (`<= 3000 ms`), live WS `p50: 51 ms`, `p95: 80 ms`, `p99: 94 ms`, `max: 126 ms`, `0` missing/duplicates/out-of-order, `322/322` `GENERATED` commentary (`99.69%` first-attempt), moderation `28/28`, Ask the Match `17/17`.
- **Public Cloudflare Quick Tunnel 15-min 50-client test (`15,590` samples)**: `p50: 202 ms`, `p95: 255 ms`, `p99: 313 ms`, `0` missing/duplicates/out-of-order, `0` drops, `10/10` mid-run reconnect replays. However, `51 / 15,590` (`0.33%`) samples exceeded `1000 ms` (`max: 2516 ms`). A simultaneous side-by-side diagnostic confirmed local loopback stayed `<= 187 ms` (`p50: 59 ms`) while public clients experienced synchronized HTTP/2 tunnel / Wi-Fi WAN stalls.

## Known Limitations & Deployment Architecture

- **Public Latency Over Quick Tunnel**: Local backend 50-client fan-out strictly passes `<= 1000 ms` (`max: 126 ms`), whereas the public Cloudflare Quick Tunnel over residential/hotspot Wi-Fi experienced occasional synchronized transport spikes (`51/15,590` > `1000 ms`). Accordingly, the strict `<= 1000 ms` maximum latency target is verified locally and **not** claimed over the public Quick Tunnel.
- **Self-Hosted Ephemeral URL**: The live demo is currently self-hosted on Apple M1 (`npm run build && npm run selfhost`) via `cloudflared` Quick Tunnel rather than deployed to Render/Vercel; `*.trycloudflare.com` URLs are temporary and require the host machine to stay awake. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for the target Render + Vercel + Neon + Upstash cloud architecture.
