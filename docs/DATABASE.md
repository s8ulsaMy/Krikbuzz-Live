# Krikbuzz Live — Database Architecture (`docs/DATABASE.md`)

PostgreSQL 17 is the durable source of truth for Krikbuzz Live, accessed through **Prisma ORM 7.10.1** using the **`@prisma/adapter-pg`** driver adapter and `pg` connection pooling.

---

## 1. Enums

| Enum | Values | Notes |
| --- | --- | --- |
| `UserRole` | `FAN`, `ADMIN` | Role-based access control |
| `PlayerRole` | `BATTER`, `BOWLER`, `ALL_ROUNDER`, `WICKET_KEEPER` | Player specialization |
| `MatchStatus` | `SCHEDULED`, `LIVE`, `PAUSED`, `COMPLETED` | Match lifecycle state |
| `InningsStatus` | `NOT_STARTED`, `IN_PROGRESS`, `COMPLETED` | Innings lifecycle state |
| `MatchOverStatus` | `OPEN`, `IN_PROGRESS`, `COMPLETED` | Prediction locking state |
| `ExtraType` | `WIDE`, `NO_BALL`, `BYE`, `LEG_BYE`, `PENALTY` | Extras classification |
| `WicketType` | `BOWLED`, `CAUGHT`, `CAUGHT_AND_BOWLED`, `LBW`, `RUN_OUT`, `STUMPED`, `HIT_WICKET` | Dismissal mode |
| `PredictionBucket` | `0-5`, `6-10`, `11+` | Mapped to exact API strings via `@map` |
| `CommentaryStatus` | `PENDING`, `PROCESSING`, `GENERATED`, `FAILED` | Async Gemini commentary lifecycle |
| `OutboxStatus` | `PENDING`, `PROCESSING`, `PUBLISHED`, `FAILED` | Transactional outbox relay state |

---

## 2. Data Models, Keys, Constraints & Indexes

### `User`
- **PK**: `id` (`cuid`)
- **Unique**: `email`
- **Indexes**: `role`
- **Relations**: `predictions` (`Prediction[]`), `chatMessages` (`ChatMessage[]`)
- Stores `passwordHash` only (no plaintext passwords).

### `Team`
- **PK**: `id` (`cuid`)
- **Unique**: `code`
- **Relations**: `players` (`Player[]`), `homeMatches` (`Match[]`), `awayMatches` (`Match[]`), `battingInnings` (`Innings[]`), `bowlingInnings` (`Innings[]`)

### `Player`
- **PK**: `id` (`cuid`)
- **Unique**: `(teamId, battingOrder)`
- **Indexes**: `teamId`
- **Relations**: `team` (`Team`, `onDelete: Restrict`), plus innings/ball player relations

### `Match`
- **PK**: `id` (`cuid`, explicitly supports `"demo"`)
- **Indexes**: `status`
- **Check Constraints**: `lastBallSeq >= 0`, `currentInnings >= 1`
- **Relations**: `homeTeam`, `awayTeam` (`onDelete: Restrict`), `innings`, `overs`, `balls`, `chatMessages`

### `Innings`
- **PK**: `id` (`cuid`)
- **Unique**: `(matchId, inningsNumber)`
- **Indexes**: `matchId`
- **Check Constraints**: `runs >= 0`, `wickets BETWEEN 0 AND 10`, `legalBalls >= 0`
- **Relations**: `match`, `battingTeam`, `bowlingTeam`, `striker?`, `nonStriker?`, `currentBowler?` (`onDelete: Restrict`), `overs`, `balls`

### `MatchOver`
- **PK**: `id` (`cuid`)
- **Unique**: `(inningsId, overNumber)`
- **Indexes**: `(matchId, status)`
- **Check Constraints**: `overNumber >= 1`, `totalRuns >= 0`, `legalBalls BETWEEN 0 AND 6`
- **Relations**: `match`, `innings` (`onDelete: Restrict`), `balls`, `predictions`

### `Ball`
- **PK**: `id` (`cuid`)
- **Unique**: `(matchId, seq)`
- **Indexes**: `(matchId, seq)`, `(inningsId, overNumber)`, `overId`, `strikerId`, `bowlerId`
- **Check Constraints**:
  - `seq > 0`, `overNumber >= 1`, `deliveryNumber >= 1`
  - `batterRuns >= 0`, `extraRuns >= 0`, `totalRuns = batterRuns + extraRuns`
  - Legal consistency: `(isLegal = true AND legalBallNumber BETWEEN 1 AND 6) OR (isLegal = false AND legalBallNumber IS NULL)`
  - Wicket consistency: `(isWicket = true AND wicketType IS NOT NULL) OR (isWicket = false AND wicketType IS NULL AND dismissedPlayerId IS NULL)`
- **Relations**: `match`, `innings`, `over`, `striker`, `nonStriker`, `bowler`, `dismissedPlayer?` (`onDelete: Restrict`), `commentary?`

### `Prediction`
- **PK**: `id` (`cuid`)
- **Unique**: `(userId, overId)`
- **Indexes**: `overId`, `points`
- **Check Constraints**: `points IS NULL OR points IN (0, 3, 10)`
- **Relations**: `user`, `over` (`onDelete: Restrict`)

### `ChatMessage`
- **PK**: `id` (`cuid`)
- **Indexes**: `(matchId, createdAt)`
- **Relations**: `match`, `user` (`onDelete: Restrict`)
- Stores approved fan chat messages only.

### `Commentary`
- **PK**: `id` (`cuid`)
- **Unique**: `ballId`
- **Relations**: `ball` (`onDelete: Restrict`)

### `OutboxEvent`
- **PK**: `id` (`cuid`)
- **Unique**: `eventKey`
- **Indexes**: `(status, availableAt)`, `(aggregateType, aggregateId)`

---

## 3. Core Architectural Designs

- **Sequence Allocation Strategy**: `Match.lastBallSeq` is persisted in PostgreSQL (default `0`). New deliveries atomically increment `Match.lastBallSeq` inside a PostgreSQL transaction and assign `Ball.seq = newSeq`. `deliveryNumber` counts physical deliveries in an over, `legalBallNumber` counts legal balls (`1..6`, `NULL` for wides/no-balls), and `seq` is the match-wide monotonic stream cursor.
- **Prediction Locking Design**: At the start of an innings, Over 1 is created as `OPEN`. When the first ball of an `OPEN` over is bowled, that over transitions to `IN_PROGRESS` (locking predictions) and the next over is created as `OPEN`. Predictions are only accepted for `OPEN` overs — never gated by frontend timers.
- **Commentary Persistence**: Every `Ball` has at most one `Commentary` record (`ballId` unique), initialized as `PENDING` and updated asynchronously by the AI commentary worker without blocking live ball broadcasts.
- **Transactional Outbox**: Ball persistence, innings/over updates, and `OutboxEvent` creation occur inside a single `prisma.$transaction(...)`. The outbox relay claims `PENDING` events and publishes them to Redis Pub/Sub.

---

## 4. Migrations, Seeding & Connections

- **Prisma 7 Config**: [server/prisma.config.js](file:///Users/samsoloman/Desktop/KrikBuzz/Krikbuzz-Live/server/prisma.config.js) configures schema, migrations (`server/prisma/migrations/`), seed (`node prisma/seed.js`), and `DIRECT_URL` for migrations.
- **Runtime Pool**: [server/src/config/prisma.js](file:///Users/samsoloman/Desktop/KrikBuzz/Krikbuzz-Live/server/src/config/prisma.js) uses a single `pg.Pool` + `@prisma/adapter-pg` + `PrismaClient` singleton connected via `DATABASE_URL`.
- **Local Setup**:
  1. Start PostgreSQL 17: `npm run db:up`
  2. Apply migrations: `npm run db:migrate:deploy` (or `npm run db:migrate:dev` in development)
  3. Seed demo match (`"demo"`): `npm run db:seed`
  4. Verify schema, constraints, and idempotency: `npm run db:verify`
- **Production (e.g. Neon)**:
  - `DATABASE_URL` = pooled connection string (runtime traffic).
  - `DIRECT_URL` = direct connection string (Prisma migrations).
