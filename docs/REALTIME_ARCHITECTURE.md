# Krikbuzz Live — Realtime Architecture (`docs/REALTIME_ARCHITECTURE.md`)

## 1. End-to-End Event Pipeline
1. **PostgreSQL (Source of Truth)**: The simulator atomically persists each `Ball`, increments `Match.lastBallSeq`, and writes an `OutboxEvent` (`aggregateType = "MATCH"`, `aggregateSeq = seq`, `eventKey = "ball:<matchId>:<seq>"`) inside a single database transaction.
2. **Outbox Dispatcher (`server/src/workers/outbox.worker.js`)**: Acquires a PostgreSQL session-level advisory lock (`OUTBOX_LOCK_KEY`), claims pending events in per-match `aggregateSeq` order without holding row locks across network I/O, publishes wake-up notifications to Redis (`krikbuzz:match:<matchId>:events`), and marks events `PUBLISHED`.
3. **Redis Pub/Sub**: Uses separate publisher and subscriber connections (`redis` v6, TLS supported via `rediss://`). API instances subscribe once to `krikbuzz:match:*:events`.
4. **WebSocket Hub (`server/src/websocket/`)**: Native `ws` server attached to the single Express HTTP server on `/ws?matchId=<id>&since=<seq>`.

## 2. Race-Free Replay Barrier & Live Delivery
- Before starting replay, the Redis subscriber is active and the client is registered in its `MatchRoom` with `lastSentSeq = since`.
- `MatchRoom` serializes all reads/sends through a single per-room drain loop:
  1. Reads `Match.lastBallSeq` as the high-water mark.
  2. Queries PostgreSQL `Ball` records in bounded batches of `500` (`seq > cursor AND seq <= highWaterMark`, ordered `seq ASC`).
  3. Serializes each `ball` JSON envelope once and sends only to clients with `conn.lastSentSeq < ball.seq`.
  4. Any Redis notifications or new clients arriving during the drain set `dirty = true`, triggering an immediate follow-up catch-up pass — preventing lost or duplicate events.

## 3. Connection Management, Heartbeat & Backpressure
- **Heartbeat**: Pings clients at `WS_HEARTBEAT_INTERVAL_MS`; terminates unresponsive sockets on missed `pong` and removes them from room membership.
- **Backpressure**: If `ws.bufferedAmount > WS_MAX_BUFFERED_BYTES` (`1048576` default), the slow consumer is closed with WebSocket code `1013` so it can reconnect and replay from its last `seq`.
- **Redis Recovery**: On Redis subscriber reconnect, all active rooms automatically trigger a PostgreSQL catch-up drain.

## 4. Horizontal Scaling & Limitations
- Multiple backend instances share PostgreSQL and Redis Pub/Sub with zero shared in-memory state.
- **Local vs Public Measurements**: Latency benchmarks in `redis-fanout.test.js` measure local loopback delivery; public internet latency depends on client network RTT and TLS termination.
