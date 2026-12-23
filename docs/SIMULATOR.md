# Krikbuzz Live — Always-Live Simulator (`docs/SIMULATOR.md`)

## 1. Worker Architecture
The simulator runs as a dedicated background process (`server/src/simulator/simulator.worker.js`), separate from the Express HTTP/WebSocket process.
- **Development**: Started alongside `server` and `client` via `npm run dev` (or standalone via `npm run dev:simulator`).
- **Production**: Run as an independent worker process (`npm run simulator`).

## 2. Single-Producer Advisory Lock
- `simulator.lock.js` opens a dedicated `pg.Client` connection and executes `SELECT pg_try_advisory_lock($1)`.
- If another worker holds the lock, the second worker logs cleanly and exits (`0`).
- PostgreSQL automatically releases the session-level lock if the worker disconnects or crashes.

## 3. Deadline Scheduling & Recovery
- `simulator.scheduler.js` uses a non-overlapping deadline loop (`SIMULATOR_INTERVAL_MS=2000`, warning threshold `3000ms`).
- On each tick, `ball.service.js` locks the `Match` row (`FOR UPDATE`) inside a `Serializable` Prisma transaction, skips if `status !== 'LIVE'` (respecting `PAUSED`), atomically increments `Match.lastBallSeq`, persists `Ball`, updates `MatchOver` & `Innings`, writes `OutboxEvent` (`ball:<matchId>:<seq>`, `ball.created`, `PENDING`), and creates `Commentary` (`PENDING`).
- On restart, the worker resumes seamlessly from persisted PostgreSQL state without resetting `lastBallSeq`.

## 4. Admin Controls
- `POST /api/matches/:id/simulate` (`ADMIN` only via `requireAuth` + `requireRole('ADMIN')`) accepts `{ "action": "pause" | "resume" }` to toggle `Match.status` between `PAUSED` and `LIVE`.
