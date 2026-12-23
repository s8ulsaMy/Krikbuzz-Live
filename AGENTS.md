# AGENTS.md — Krikbuzz Live Development Rules & Standards

## 1. Project Identity
- **Project**: Krikbuzz Live — A real-time cricket match centre with AI.
- **Event**: Acciojob INDIA AI OPEN Full Stack Developer Challenge.
- **Repository**: Work strictly inside this cloned repository (`Krikbuzz-Live`). Do not create another Git repository, modify `origin` remotes, or push to GitHub without explicit user approval.

## 2. Required Technology Stack
- **Language**: JavaScript ES Modules (`"type": "module"`) across both `client/` and `server/`. Do not use CommonJS (`require`, `module.exports`).
- **Frontend**: React + Vite (mobile-first responsive UI).
- **Backend**: Node.js + Express.
- **Realtime**: Native WebSockets via `ws`, attached to the **single** HTTP server alongside Express.
- **Database & ORM**: PostgreSQL + Prisma ORM.
- **Cache, Pub/Sub & Rate Limiting**: Redis.
- **Auth & Validation**: JWT (`jsonwebtoken`), `bcrypt`, and `zod`.
- **AI**: Google Gemini API.

## 3. Core Architectural Invariants
1. **PostgreSQL as Durable Source of Truth**:
   - All users, matches (including the always-live `"demo"` match), ball-by-ball deliveries (with monotonic `sequenceNumber`), predictions, leaderboard standings, chat messages, and outbox events must be persisted in PostgreSQL.
2. **Transactional Ball Persistence & Outbox Pattern**:
   - Persisting a ball delivery, updating match state, and creating the corresponding `OutboxEvent` MUST execute inside a single `prisma.$transaction(...)`.
   - An outbox dispatcher publishes committed events to Redis Pub/Sub and marks them published. Never publish directly from request/simulator handlers before DB commit.
3. **Single Logical Simulator Producer**:
   - The match simulator for `"demo"` must run with a single logical producer at any time, coordinated via a Redis distributed lock/lease so multi-instance deployments cannot produce duplicate balls or conflicting `sequenceNumber`s.
4. **Non-Blocking AI Processing**:
   - AI commentary generation, AI chat moderation, and AI "Ask the Match" must **never** block live ball broadcasting or WebSocket event delivery.
   - Broadcast the raw ball event immediately; run Gemini commentary/moderation asynchronously and emit follow-up update events when ready.
5. **Reconnection with Complete Historical Ball Replay**:
   - WebSocket clients track the latest `sequenceNumber` received. On reconnect, the server replays all missed persisted balls (`sequenceNumber > lastSeq`) from PostgreSQL in order before/while streaming live Redis Pub/Sub events, deduplicating by `sequenceNumber`.
6. **Accurate Cricket Score Calculations**:
   - Legal deliveries increment balls/overs (`0.1`..`0.6` -> `1.0`); wides and no-balls add extra runs without consuming a legal ball in the over.
   - Strike rotation, wickets, extras, innings transitions, and run rates must be computed by a deterministic, unit-tested domain engine.

## 4. Coding & Security Standards
- **Validation**: Validate all environment variables, REST payloads, query params, and incoming WebSocket messages using `zod`.
- **Authentication & RBAC**:
  - Hash passwords with `bcrypt`.
  - Verify JWTs on protected REST routes and WebSocket connections.
  - Enforce `USER` and `ADMIN` roles server-side; never trust client-supplied user IDs or roles.
  - Simulation controls (start, pause, resume, speed, reset, manual ball) are strictly `ADMIN`-only.
- **Rate Limiting**: Use Redis-backed shared rate limiting for auth endpoints, chat messages, predictions, and AI "Ask the Match".
- **Secrets**: Never commit `.env` files, API keys, JWT secrets, or credentials. Provide `.env.example` with placeholder keys only.
- **Modularity**: Keep routes thin, business logic in services/domain modules, and database access isolated to Prisma repositories.
- **No Fake Runtime Data**: Do not hardcode mock match feeds in production paths; `"demo"` must be driven by PostgreSQL + the persistent simulator.

## 5. Monorepo Structure
- `client/` — React + Vite mobile-first frontend.
- `server/` — Express + `ws` backend, Prisma schema/migrations, simulator, outbox worker, and AI services.
- `scripts/` — Setup, seed, verification, and operational scripts.
- `docs/` — Architecture and implementation documentation.
