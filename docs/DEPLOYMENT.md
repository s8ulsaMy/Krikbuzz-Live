# Krikbuzz Live — Production Deployment Guide

> [!NOTE]
> **Current Evaluation Deployment**: For zero-cost public demonstration, Krikbuzz Live is currently self-hosted on Apple M1 using `npm run build && npm run selfhost` (local Docker PostgreSQL 17, Redis 7, local Ollama `qwen2.5:3b-instruct-q4_K_M`, and an ephemeral `cloudflared` Quick Tunnel). It is **not** currently deployed to Render or Vercel; the Render/Vercel blueprint below documents the target multi-service cloud architecture.

## Production Architecture

```mermaid
flowchart LR
  User["Fan / Admin Browser"] -->|HTTPS| Vercel["Vercel (React + Vite SPA)"]
  User -->|HTTPS REST + WSS /ws| RenderAPI["Render Web Service (Express + ws)"]
  RenderAPI -->|Pooled DATABASE_URL| Neon[("Neon PostgreSQL 17")]
  RenderAPI -->|Pub/Sub + Lua Rate Limit (rediss://)| Upstash[("Upstash Redis")]
  RenderAPI -->|AI Moderation + Ask Match| Gemini["Google Gemini API"]
  Sim["Render Worker: Simulator"] -->|WORKER_DATABASE_URL (advisory lock)| Neon
  Outbox["Render Worker: Outbox Dispatcher"] -->|WORKER_DATABASE_URL (advisory lock)| Neon
  Outbox -->|Publish notifications (rediss://)| Upstash
  AIWorker["Render Worker: AI Commentary"] -->|DATABASE_URL| Neon
  AIWorker -->|Generate commentary| Gemini
```

## Environment Variables Reference

| Variable | Service(s) | Required | Classification | Production Purpose |
| --- | --- | --- | --- | --- |
| `NODE_ENV` | Render API & Workers | Yes | Public | Must be `production`. Enables strict env checks and safe error responses. |
| `PORT` | Render API | Auto (Render) | Public | HTTP + WS listening port (Render injects; local default `4000`). |
| `HOST` | Render API | Yes | Public | Bind address `0.0.0.0`. |
| `CORS_ORIGIN` | Render API | Yes | Public | Comma-separated exact Vercel origin(s), e.g. `https://krikbuzz-live.vercel.app`. Never `*`. |
| `DATABASE_URL` | Render API & AI Worker | Yes | Secret | Neon **pooled** (`-pooler`) PostgreSQL connection string with `?sslmode=require`. |
| `DIRECT_URL` | Migration CLI | Yes | Secret | Neon **direct** (non-pooled) PostgreSQL connection string for `prisma migrate deploy`. |
| `WORKER_DATABASE_URL` | Simulator & Outbox Workers | Yes | Secret | Neon **direct** connection string for session-level `pg_try_advisory_lock`. |
| `REDIS_URL` | Render API & Outbox Worker | Yes | Secret | Upstash Redis **TCP/TLS** URL (`rediss://default:<token>@<host>:<port>`). Never use REST URL. |
| `REDIS_ENABLED` | Render API & Outbox Worker | Yes | Public | Must be `true` in production. |
| `JWT_SECRET` | Render API | Yes | Secret | Cryptographically random secret (>= 32 chars). |
| `JWT_EXPIRES_IN` | Render API | Optional | Public | Token TTL (default `1h`). |
| `GEMINI_API_KEY` | Render API & AI Worker | Yes | Secret | Google Gemini API key (backend only). |
| `GEMINI_MODEL` | Render API & AI Worker | Yes | Public | Verified model name (`gemini-2.5-flash`). |
| `AI_MODERATION_ENABLED` | Render API | Yes | Public | Must be `true` in production (fail-closed chat moderation). |
| `SIMULATOR_ENABLED` | API=`false`, Simulator=`true` | Yes | Public | Ensures only the dedicated Simulator worker produces balls. |
| `OUTBOX_ENABLED` | API=`false`, Outbox=`true` | Yes | Public | Ensures only the dedicated Outbox worker publishes events. |
| `AI_COMMENTARY_ENABLED` | API=`false`, AI Worker=`true` | Yes | Public | Ensures only the dedicated AI worker claims commentary jobs. |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_NAME` | One-off CLI (`admin:create`) | On bootstrap | Secret | Used only when running `npm run admin:create`. |
| `VITE_API_URL` | Vercel Frontend | Yes | Public | Public Render API origin (`https://<render-api>.onrender.com`). |
| `VITE_WS_URL` | Vercel Frontend | Yes | Public | Public Render WebSocket URL (`wss://<render-api>.onrender.com/ws`). |

## Database Setup (Neon PostgreSQL 17)

1. Create a Neon project in a region close to your Render services (e.g., Singapore / `ap-southeast-1`).
2. In the Neon Console **Connection Details**:
   - Copy the **Pooled connection** string (host includes `-pooler`) -> use as `DATABASE_URL`.
   - Copy the **Direct connection** string (no `-pooler`) -> use as `DIRECT_URL` and `WORKER_DATABASE_URL`.
   - Ensure `?sslmode=require` is present.
3. **Why `WORKER_DATABASE_URL` must be direct**: Neon's transaction pooler does not preserve session-level `pg_try_advisory_lock` used by the Simulator and Outbox Dispatcher.

## Controlled Production Migration Procedure

Run migrations **once** from a controlled operator environment (never inside worker or API startup):

```bash
# 1. Export production DATABASE_URL and DIRECT_URL in your operator shell (never commit)
# 2. Verify schema and inspect pending migrations
npm run db:validate
npx --workspace=server prisma migrate status

# 3. Apply tracked migrations once
npm run db:migrate:deploy

# 4. Verify status and seed the demo match idempotently (first deploy only)
npx --workspace=server prisma migrate status
npm run db:seed
```

## Upstash Redis Setup

1. Create an Upstash Redis database in the same region as Render.
2. Copy the **TCP (TLS) `rediss://`** URL (do **not** use the HTTP REST URL, as `node-redis` Pub/Sub and Lua rate-limiting require TCP/TLS).

## Render Services (`render.yaml`)

1. Connect the GitHub repository (`krikbuzz-live`) in Render via Blueprint (`render.yaml`) or manually create the 4 services in the same region:
   - **Web Service (`krikbuzz-live-api`)**: Build `npm ci && npm run db:generate`, Start `npm run start`, Health Check `/api/ready`.
   - **Background Worker (`krikbuzz-live-simulator`)**: Build `npm ci && npm run db:generate`, Start `npm run simulator`.
   - **Background Worker (`krikbuzz-live-outbox`)**: Build `npm ci && npm run db:generate`, Start `npm run outbox`.
   - **Background Worker (`krikbuzz-live-ai-worker`)**: Build `npm ci && npm run db:generate`, Start `npm run worker:ai`.

## Vercel Frontend (`vercel.json`)

1. Import the GitHub repository in Vercel with **Root Directory** = `.` (monorepo root) and **Framework Preset** = `Vite`.
2. Build settings (defined in `vercel.json`):
   - **Install Command**: `npm ci`
   - **Build Command**: `npm run build`
   - **Output Directory**: `client/dist`
3. Set `VITE_API_URL` and `VITE_WS_URL` in Vercel Environment Variables (Production & Preview).
4. SPA rewrites in `vercel.json` route `/match/demo`, `/match/demo/scorecard`, `/login`, `/admin`, etc. to `/index.html` while preserving `/assets/*`.

## Deployment Order

1. Provision Neon PostgreSQL & Upstash Redis.
2. Run controlled `npm run db:migrate:deploy` and `npm run db:seed` against Neon.
3. Deploy Render API (`krikbuzz-live-api`) and verify `GET /api/health` and `GET /api/ready`.
4. Deploy Render Workers (`simulator`, `outbox`, `ai-worker`).
5. Deploy Vercel frontend with `VITE_API_URL` and `VITE_WS_URL`, then update Render `CORS_ORIGIN` to the exact Vercel origin.
6. Run `node scripts/public-ws-benchmark.mjs --url wss://<render-domain>/ws --clients 50` to verify public 50-client delivery.

## Rollback Plan

- **Frontend**: Instant rollback in Vercel Deployments to the previous immutable deployment.
- **Backend / Workers**: Roll back to the previous Render deploy. Never run `prisma migrate reset` on production.
