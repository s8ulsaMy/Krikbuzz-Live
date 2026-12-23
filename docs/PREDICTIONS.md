# Krikbuzz Live — Predictions & Live Leaderboard (`docs/PREDICTIONS.md`)

## 1. Prediction API (`POST /api/matches/:id/predictions`)
- **Authentication & Role**: Requires JWT (`requireAuth`) and `FAN` role (`requireRole('FAN')`). `ADMIN` accounts receive HTTP `403`.
- **Request Body** (strictly validated with Zod):
  ```json
  { "innings": 1, "over": 6, "bucket": "6-10" }
  ```
- **Allowed Buckets**: `"0-5"`, `"6-10"`, `"11+"`.
- **Response (`201 Created`)**:
  ```json
  {
    "prediction": {
      "id": "...",
      "matchId": "demo",
      "innings": 1,
      "over": 6,
      "bucket": "6-10",
      "points": 0,
      "status": "pending"
    }
  }
  ```

## 2. Atomic Over Locking
- Both `ball.service.js` and `prediction.service.js` acquire row locks in the same order: `Match (FOR UPDATE)` → `MatchOver (FOR UPDATE)`.
- Predictions are accepted **only** while `MatchOver.status === 'OPEN'` (`IN_PROGRESS`, `COMPLETED`, and `CANCELLED` return HTTP `409`).
- Duplicate predictions for `(userId, overId)` are enforced by PostgreSQL's unique constraint (`P2002` → HTTP `409`).

## 3. Scoring & Early Innings Completion
- **Actual Over Runs**: `SUM(Ball.totalRuns)` for the over (including batter runs, wides, no-balls, byes, leg-byes, penalties).
- **Bucket Classification**: `0–5` → `"0-5"`, `6–10` → `"6-10"`, `11+` → `"11+"`.
- **Points**: Exact bucket = `10`, adjacent bucket = `3`, non-adjacent = `0`.
- **Idempotency**: Scoring runs inside the over-completion transaction (`MatchOver` locked `FOR UPDATE`, updating `PENDING` → `SCORED` with `scoredAt`). Repeated calls find zero `PENDING` predictions and award no extra points.
- **VOID Predictions**: When an innings ends early, unused `OPEN` overs transition to `CANCELLED` and their `PENDING` predictions transition to `VOID` (`points = 0`), excluded from leaderboard counts.

## 4. Live Leaderboard (`GET /api/matches/:id/leaderboard`)
- Public endpoint using a single PostgreSQL aggregation over `SCORED` predictions.
- **Deterministic Ordering**: `points DESC`, `correctPredictions DESC` (`points = 10`), `completedPredictions DESC`, `userId ASC`.
- **Realtime Updates**: Over scoring writes an idempotent `leaderboard.updated` `OutboxEvent`, which fans out via Redis Pub/Sub to emit `{ "type": "leaderboard", "matchId", "innings", "over" }` on WebSocket rooms so clients refetch the authoritative leaderboard API.
