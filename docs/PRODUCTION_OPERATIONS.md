# Krikbuzz Live — Production Operations Runbook

## Service Startup Commands

- **API + WebSocket Server**: `npm run start` (`SIMULATOR_ENABLED=false`, `OUTBOX_ENABLED=false`, `AI_COMMENTARY_ENABLED=false`)
- **Simulator Worker**: `npm run simulator` (`SIMULATOR_ENABLED=true`, `WORKER_DATABASE_URL` required)
- **Outbox Dispatcher**: `npm run outbox` (`OUTBOX_ENABLED=true`, `WORKER_DATABASE_URL` & `REDIS_URL` required)
- **AI Commentary Worker**: `npm run worker:ai` (`AI_COMMENTARY_ENABLED=true`, `GEMINI_API_KEY` required)

## Health & Readiness Endpoints

- `GET /api/health` — Liveness contract: returns HTTP `200` `{"status":"ok"}`.
- `GET /api/ready` — Readiness probe: checks PostgreSQL (`SELECT 1`) and Redis (`PING` when `REDIS_ENABLED=true`). Returns HTTP `200` `{"status":"ready","checks":{"database":"ok","redis":"ok"}}` or HTTP `503` `not_ready`.

## Ownership & Concurrency Guarantees

- **Simulator**: Acquires session-level PostgreSQL advisory lock (`DEFAULT_SIMULATOR_LOCK_ID`) via `WORKER_DATABASE_URL`. Only one active producer writes deliveries; `Match.lastBallSeq` increments atomically in PostgreSQL.
- **Outbox Dispatcher**: Acquires session-level advisory lock (`OUTBOX_LOCK_KEY`) via `WORKER_DATABASE_URL`. Publishes committed `OutboxEvent` rows to Upstash Redis and retains `FAILED` events after `OUTBOX_MAX_ATTEMPTS`.
- **AI Commentary Worker**: Claims `PENDING` rows atomically using `SELECT ... FOR UPDATE SKIP LOCKED`, commits `PROCESSING`, calls Gemini outside the transaction, and emits `commentary.generated` via `OutboxEvent`.

## Graceful Shutdown & Restarts

- All services listen for `SIGTERM` and `SIGINT`:
  - **API**: Stops accepting new HTTP/WS connections, closes active WebSocket clients cleanly, disconnects Redis and PostgreSQL pools.
  - **Simulator / Outbox / AI Worker**: Stops polling/ticks, awaits in-flight database transaction completion, releases advisory locks, and disconnects pools.
- Restarting any worker preserves `Match.lastBallSeq` and never creates duplicate deliveries.

## Troubleshooting

- **Readiness 503 on `/api/ready`**: Check `checks.database` and `checks.redis`. Verify Neon pooled `DATABASE_URL` (`?sslmode=require`) and Upstash `rediss://` TCP URL.
- **Duplicate-lock exit in Simulator/Outbox logs**: Expected if a second instance starts while the primary still holds the advisory lock; verify only one instance is scaled per worker service.
- **AI Commentary backlog growing**: Check `GEMINI_API_KEY` quota/rate limits (`AI_COMMENTARY_MAX_RPM`, `AI_COMMENTARY_CONCURRENCY`). Live ball broadcasting continues unaffected.
