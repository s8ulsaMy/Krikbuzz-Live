# Krikbuzz Live — AI Match Intelligence (`docs/AI_ARCHITECTURE.md`)

## 1. Gemini Provider Architecture
- Reusable backend singleton in [ai.client.js](file:///Users/samsoloman/Desktop/KrikBuzz/Krikbuzz-Live/server/src/ai/ai.client.js) and [gemini.provider.js](file:///Users/samsoloman/Desktop/KrikBuzz/Krikbuzz-Live/server/src/ai/gemini.provider.js) using `@google/genai` `3.12.0` (`ai.interactions.create`, `store: false`, `response_format` JSON schema, `AbortController` timeout, bounded concurrency).
- Model configured via `GEMINI_MODEL` (`gemini-helium`). API key never leaves the backend.

## 2. Non-Blocking AI Ball Commentary Worker
- **Worker**: [commentary.worker.js](file:///Users/samsoloman/Desktop/KrikBuzz/Krikbuzz-Live/server/src/ai/commentary/commentary.worker.js) (`npm run worker:ai` / `npm run dev:ai`), running independently of Express and the cricket simulator.
- **Claiming**: Uses `SELECT ... FOR UPDATE SKIP LOCKED` with a unique `claimToken` (`PENDING` → `PROCESSING`), committing the claim before calling Gemini outside any DB transaction.
- **Validation**: [commentary.schema.js](file:///Users/samsoloman/Desktop/KrikBuzz/Krikbuzz-Live/server/src/ai/commentary/commentary.schema.js) enforces single-line plain text `<= 180` chars, no Markdown, no URLs, no invented numbers, and no ungrounded wickets/boundaries.
- **Outbox & Realtime**: Persisting `GENERATED` writes `commentary.generated` (`commentary:<matchId>:<seq>:generated`) to `OutboxEvent`, fanning out via Redis Pub/Sub to WebSocket `type: "commentary"` (isolated from `type: "ball"`).
- **Retry & Recovery**: Exponential backoff + jitter up to `AI_COMMENTARY_MAX_ATTEMPTS`, stale `PROCESSING` recovery, and `FAILED` preservation.
- **History API**: `GET /api/matches/:id/commentary?since=<seq>`.

## 3. Grounded Ask the Match (`POST /api/matches/:id/ask`)
1. **Validation & Rate Limit**: Strict Zod `{ question }` (1–300 chars), shared Redis rate limiter (`ASK_MATCH_RATE_LIMIT_MAX` / `ASK_MATCH_RATE_LIMIT_WINDOW_MS`).
2. **Allowlisted Classification**: [question-classifier.js](file:///Users/samsoloman/Desktop/KrikBuzz/Krikbuzz-Live/server/src/ai/ask-match/question-classifier.js) maps to `CURRENT_SCORE`, `CURRENT_WICKETS`, `CURRENT_OVERS`, `CURRENT_RUN_RATE`, `TOP_SCORER`, `TOP_WICKET_TAKER`, `RUNS_IN_OVER`, `LAST_OVER_RUNS`, `BOUNDARIES`, `EXTRAS`, or `UNSUPPORTED`. Zero LLM-generated SQL.
3. **Database Grounding**: [ask-match.repository.js](file:///Users/samsoloman/Desktop/KrikBuzz/Krikbuzz-Live/server/src/ai/ask-match/ask-match.repository.js) aggregates authoritative PostgreSQL `Innings`, `MatchOver`, `Ball`, and `Player` records.
4. **Placeholder Validation**: [answer-generator.js](file:///Users/samsoloman/Desktop/KrikBuzz/Krikbuzz-Live/server/src/ai/ask-match/answer-generator.js) validates `{{factKey}}` placeholders and rejects any raw numeric literals outside verified placeholders, falling back to deterministic backend templates when needed.
