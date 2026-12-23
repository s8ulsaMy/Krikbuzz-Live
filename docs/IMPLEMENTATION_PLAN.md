# Krikbuzz Live — Implementation Plan

## 1. Architecture Overview

Krikbuzz Live is a modular monorepo (`client/`, `server/`, `scripts/`, `docs/`) built with JavaScript ES Modules.

### Key Architectural Decisions
- **Single HTTP Server**: Node.js `http.Server` hosts both the Express REST API and the native `ws` `WebSocketServer` (authenticating upgrades via JWT or guest/session token as configured, with `USER` / `ADMIN` RBAC).
- **PostgreSQL as Durable Source of Truth**: Prisma ORM manages `User`, `Match`, `Ball`, `OutboxEvent`, `Prediction`, `ChatMessage`, and `ScoreAudit`/leaderboard state.
- **Transactional Outbox Pattern**: Every ball delivery, match state update, and `OutboxEvent` record is written atomically inside `prisma.$transaction`. The outbox publisher relays committed events to Redis Pub/Sub.
- **Redis Pub/Sub & Shared Rate Limiting**:
  - Pub/Sub fans out live ball events, AI commentary updates, chat messages, moderation updates, and leaderboard updates across all server instances.
  - Redis also backs shared sliding-window/fixed-window rate limiting and the simulator's single-producer distributed lease.
- **Single Logical Simulator Producer**: A Redis lease/lock ensures only one simulator loop advances the `"demo"` match at any moment, preventing split-brain sequence numbers.
- **Non-Blocking AI (Gemini API)**:
  - **Delivery Commentary**: Triggered asynchronously after ball commit; never delays the live ball broadcast. Emits a `ball.commentary` update event once generated.
  - **Chat Moderation**: Chat messages are persisted and broadcast (or queued per policy) without blocking live match delivery; Gemini moderation runs asynchronously and emits `chat.moderated` updates if flagged/hidden.
  - **Grounded Ask the Match**: Queries live match state and recent ball-by-ball records from PostgreSQL and passes strictly grounded context to Gemini.
- **Reconnection & Historical Replay**: Clients pass `lastSequenceNumber` on WebSocket subscribe. The server queries PostgreSQL for all balls with `sequenceNumber > lastSequenceNumber`, replays them in ascending order, and seamlessly merges live Redis Pub/Sub events with client/server sequence deduplication.

---

## 2. Proposed Folder Structure

```text
Krikbuzz-Live/
├── .gitignore
├── .env.example
├── AGENTS.md
├── package.json                  # Workspace scripts & shared tooling
├── docs/
│   ├── IMPLEMENTATION_PLAN.md
│   └── ARCHITECTURE.md           # Detailed WS/REST contracts & sequence diagrams
├── scripts/
│   ├── seed-demo.js              # Idempotent bootstrap for "demo" match & admin user
│   └── verify-setup.js           # Env, Postgres, Redis, and Gemini health checks
├── server/
│   ├── package.json
│   ├── prisma/
│   │   ├── schema.prisma
│   │   └── migrations/
│   └── src/
│       ├── index.js              # Single HTTP server + graceful shutdown
│       ├── app.js                # Express app, middleware, routes
│       ├── config/
│       │   ├── env.js            # Zod-validated environment config
│       │   ├── prisma.js         # Prisma client singleton
│       │   └── redis.js          # Redis client, pub, sub connections
│       ├── domain/
│       │   └── cricketEngine.js  # Pure cricket scoring, overs, extras, strike rotation
│       ├── middleware/
│       │   ├── auth.js           # JWT verification & RBAC guards (USER / ADMIN)
│       │   ├── rateLimit.js      # Redis-backed rate limiter
│       │   └── validate.js       # Zod request validation middleware
│       ├── modules/
│       │   ├── auth/             # Register, login, profile
│       │   ├── matches/          # Match state, ball history, replay queries
│       │   ├── predictions/      # Over-based predictions & settlement
│       │   ├── leaderboard/      # Live leaderboard queries & rankings
│       │   ├── chat/             # Persistent fan chat & moderation hooks
│       │   ├── ai/               # Gemini commentary, moderation, grounded Ask the Match
│       │   └── admin/            # Admin-only simulation controls
│       ├── realtime/
│       │   ├── wsServer.js       # Native ws server, auth, room subscriptions, replay
│       │   ├── pubsub.js         # Redis Pub/Sub bridge
│       │   └── outboxRelay.js    # Outbox poller/publisher to Redis Pub/Sub
│       └── simulator/
│           └── demoSimulator.js  # Single-producer Redis-locked ball generator for "demo"
└── client/
    ├── package.json
    ├── index.html
    ├── vite.config.js
    └── src/
        ├── main.jsx
        ├── App.jsx
        ├── api/                  # REST client & auth token management
        ├── realtime/             # WS client with reconnect & lastSequenceNumber replay
        ├── context/              # Auth & Match state providers
        ├── components/
        │   ├── Scorecard.jsx
        │   ├── BallTimeline.jsx
        │   ├── CommentaryFeed.jsx
        │   ├── PredictionsPanel.jsx
        │   ├── Leaderboard.jsx
        │   ├── FanChat.jsx
        │   ├── AskMatchPanel.jsx
        │   └── AdminControls.jsx
        └── pages/
            ├── MatchCentrePage.jsx
            ├── LoginPage.jsx
            └── RegisterPage.jsx
```

---

## 3. Implementation Phases

### Phase 0: Workspace & Environment Bootstrap
- Initialize root, `server/`, and `client/` `package.json` files with `"type": "module"`.
- Create `.env.example` covering `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `GEMINI_API_KEY`, `PORT`, and simulator settings.
- Implement Zod environment validation in `server/src/config/env.js`.
- Add `scripts/verify-setup.js` to check PostgreSQL, Redis, and environment readiness.

### Phase 1: Database Schema & Cricket Domain Core
- Design `server/prisma/schema.prisma`:
  - `User` (`id`, `email`, `username`, `passwordHash`, `role` [`USER`, `ADMIN`], `points`, timestamps).
  - `Match` (`id` e.g. `"demo"`, teams, innings, runs, wickets, legalBalls, overs, status, target, currentOver, simulationState).
  - `Ball` (`id`, `matchId`, `sequenceNumber` unique per match, `innings`, `overNumber`, `ballInOver`, `runs`, `extras`, `extraType`, `isWicket`, `wicketType`, `batsman`, `bowler`, `commentary`, `commentaryStatus`, `createdAt`).
  - `OutboxEvent` (`id`, `aggregateType`, `aggregateId`, `eventType`, `payload`, `publishedAt`, `createdAt`).
  - `Prediction` (`id`, `userId`, `matchId`, `overNumber`, `predictedOutcome`, `status` [`PENDING`, `WON`, `LOST`], `pointsAwarded`, unique `[userId, matchId, overNumber]`).
  - `ChatMessage` (`id`, `matchId`, `userId`, `content`, `moderationStatus` [`PENDING`, `APPROVED`, `FLAGGED`, `HIDDEN`], `moderationReason`, `createdAt`).
- Implement `server/src/domain/cricketEngine.js` with pure functions for:
  - Legal delivery vs wide/no-ball progression.
  - Over formatting (`overs = floor(legalBalls / 6) + "." + (legalBalls % 6)`).
  - Innings completion, target chase, and run-rate calculations.
- Unit test `cricketEngine.js` thoroughly.

### Phase 2: Authentication, RBAC & Shared Rate Limiting
- Implement `bcrypt` password hashing and `jsonwebtoken` auth tokens.
- Implement `/api/auth/register`, `/api/auth/login`, and `/api/auth/me` with Zod schemas.
- Implement `requireAuth` and `requireRole('ADMIN')` middleware.
- Implement Redis-backed rate limiting middleware for auth, chat, predictions, and AI endpoints.

### Phase 3: Single HTTP + WebSocket Server, Outbox & Redis Pub/Sub
- Create single `http.Server` sharing Express and `ws` `WebSocketServer`.
- Authenticate WebSocket connections and handle `subscribe` with `{ matchId, lastSequenceNumber }`.
- Implement historical ball replay from PostgreSQL (`sequenceNumber > lastSequenceNumber`) followed by live stream deduplication.
- Implement `OutboxRelay` to poll/publish unpublished `OutboxEvent` rows to Redis Pub/Sub and mark `publishedAt`.
- Wire Redis Pub/Sub subscriber to fan out events to locally connected `ws` clients.

### Phase 4: Always-Live `"demo"` Simulator & Admin Controls
- Create idempotent `scripts/seed-demo.js` to ensure `"demo"` match and initial admin/user accounts exist.
- Implement `demoSimulator.js` using a Redis distributed lock/lease so only one logical producer runs.
- On each tick, compute next ball via `cricketEngine.js`, persist `Ball` + `Match` update + `OutboxEvent` inside `prisma.$transaction`, and trigger over settlement when an over completes.
- Build `ADMIN`-only REST endpoints (`/api/admin/sim/start`, `pause`, `resume`, `speed`, `reset`, `ball`) validated with Zod.

### Phase 5: Over-Based Predictions & Live Leaderboard
- Implement `/api/predictions` to submit/list over-based predictions for upcoming/active overs (enforcing cutoff before over starts or defined ball threshold).
- Settle predictions transactionally when the target over completes, updating `User.points` and emitting `leaderboard.updated` via `OutboxEvent`.
- Implement `/api/leaderboard` returning top users ordered by points.

### Phase 6: Persistent Realtime Fan Chat & AI Moderation
- Implement `/api/chat/:matchId` (history + post) and/or WS chat submission with Redis rate limiting and Zod validation.
- Persist `ChatMessage` + `OutboxEvent` transactionally so chat appears in real time.
- Run Gemini AI moderation asynchronously (non-blocking) to classify toxicity/spam, update `moderationStatus`, and emit `chat.moderated` via outbox/Pub/Sub.

### Phase 7: AI Commentary & Grounded "Ask the Match"
- Implement asynchronous Gemini commentary worker triggered after ball commit: generates concise, contextual cricket commentary, updates `Ball.commentary`, and emits `ball.commentary` via outbox/Pub/Sub without ever blocking ball delivery.
- Implement `POST /api/matches/:matchId/ask` ("Ask the Match"):
  - Fetches authoritative match summary + recent deliveries from PostgreSQL.
  - Sends strictly grounded prompt to Gemini API with rate limiting and timeout/fallback handling.

### Phase 8: Mobile-First React + Vite Frontend
- Build responsive mobile-first layout with clean navigation tabs/sections for small screens and multi-column grid for desktop:
  - Live Scorecard & Match Status (`demo`).
  - Ball-by-Ball Timeline & AI Commentary Feed.
  - Reconnecting WebSocket hook (`useMatchSocket`) with automatic `lastSequenceNumber` replay.
  - Over Predictions & Live Leaderboard.
  - Moderated Realtime Fan Chat.
  - Grounded "Ask the Match" Q&A interface.
  - Admin-only Simulation Controls panel.

### Phase 9: Verification, Testing & Final Review
- Run unit tests (cricket engine, Zod schemas, prediction settlement) and integration tests (transactional outbox, WS replay, RBAC, rate limiting).
- Verify multi-instance Redis Pub/Sub broadcast and reconnection replay with zero missed or duplicate balls.
- Finalize `docs/ARCHITECTURE.md` and `README.md` with setup and run instructions.
