# Krikbuzz Live — Realtime Fan Chat & Gemini AI Moderation (`docs/CHAT_ARCHITECTURE.md`)

## 1. Chat Data Model
- `Match.lastChatSeq` (`Int @default(0)`) tracks monotonic per-match chat sequence numbers.
- `ChatMessage.seq` (`Int`) with `@@unique([matchId, seq])` and `@@index([matchId, seq])`.
- Only AI-approved messages are persisted; rejected messages are never stored or broadcast.

## 2. API Endpoints
- **`POST /api/matches/:id/chat`**:
  - Requires JWT (`requireAuth`); derives `userId` from verified token/DB user.
  - Validates `{ text }` (NFC-normalized, trimmed, 1–500 chars, strict schema).
  - Applies atomic Redis rate limit (`5` requests per `10` seconds globally per user) **before** Gemini moderation.
  - Moderates with Gemini (`gemini-helium` via `@google/genai` Interactions API); returns `422 CONTENT_REJECTED` if abusive, `503` if AI or Redis is unavailable (fail-closed).
  - Persists `ChatMessage` + `OutboxEvent` (`aggregateType = "MATCH_CHAT"`, `eventType = "chat.created"`, `eventKey = "chat:<matchId>:<seq>"`) in one PostgreSQL transaction (`201 Created`).
- **`GET /api/matches/:id/chat?cursor=<seq>&limit=50`**:
  - Public chronological history endpoint with cursor-based pagination (default `50`, max `100`).

## 3. Atomic Redis Sliding-Window Rate Limiter
- Implemented via [chat-rate-limit.lua](file:///Users/samsoloman/Desktop/KrikBuzz/Krikbuzz-Live/server/src/rate-limit/chat-rate-limit.lua) using Redis `TIME`, `ZREMRANGEBYSCORE`, `ZCARD`, `ZADD`, and `PEXPIRE` on `krikbuzz:chat:rate:<userId>`.
- Returns HTTP `429` with `Retry-After` header when exceeded; fails closed with `503` if Redis is unavailable.

## 4. Gemini Moderation Schema & Fail-Closed Policy
- Uses `@google/genai` `interactions.create` with `store: false`, `response_format` JSON schema, and system instructions classifying `none`, `hate`, `harassment`, `threat`, `sexual`, `severe_abuse`, `other`.
- Validates every AI response with Zod (`moderationDecisionSchema`). Any timeout, error, or malformed response returns HTTP `503` without persisting or broadcasting.

## 5. Realtime Fan-Out & Frontend Service
- `OutboxEvent` (`chat.created`) fans out over Redis Pub/Sub to `MatchRoom.notifyChat()`, which runs an isolated `runChatDrain()` loop (never blocking `ball` delivery) querying PostgreSQL and emitting `{ type: "chat", matchId, seq, message }`.
- Frontend [chat.service.js](file:///Users/samsoloman/Desktop/KrikBuzz/Krikbuzz-Live/client/src/services/chat.service.js), [useMatchChat.js](file:///Users/samsoloman/Desktop/KrikBuzz/Krikbuzz-Live/client/src/hooks/useMatchChat.js), and `client/src/components/chat/` handle history loading, WS deduplication by `message.id`, and safe text rendering.
