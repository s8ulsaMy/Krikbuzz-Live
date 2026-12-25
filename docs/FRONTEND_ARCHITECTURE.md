# Krikbuzz Live — Frontend Architecture

## Overview

The Krikbuzz Live frontend is a responsive, mobile-first React 19 + Vite 6 single-page application using React Router 7 and JavaScript ES Modules. It connects directly to the Express REST API (`/api/*`) and the single-server native WebSocket hub (`/ws?matchId=<id>&since=<seq>`).

## Routing & Access Control

| Route | Page | Access | Purpose |
| --- | --- | --- | --- |
| `/` | `HomePage` | Public | Lists matches from `GET /api/matches` with live score summary and entry to `/match/demo`. |
| `/login` | `LoginPage` | Public | Authenticates via `POST /api/auth/login` and stores JWT in `sessionStorage`. |
| `/signup` | `SignupPage` | Public | Registers a `FAN` account via `POST /api/auth/signup` (no client role selection). |
| `/match/:matchId` | `MatchCentrePage` | Public (actions require auth) | Live scoreboard, ball feed, AI commentary, over predictions, leaderboard, fan chat, Ask the Match. |
| `/match/:matchId/scorecard` | `ScorecardPage` | Public | Full batting, bowling, extras, did-not-bat, and fall-of-wickets breakdown via `GET /api/matches/:id/scorecard`. |
| `/match/:matchId/predictions` | `PredictionsPage` | Public view / `FAN` submit | Dedicated over prediction view for the active `OPEN` over. |
| `/match/:matchId/leaderboard` | `LeaderboardPage` | Public | Dedicated live fan leaderboard (`GET /api/matches/:id/leaderboard`). |
| `/admin` | `AdminPage` | `ProtectedRoute` (`admin`) | Pause/Resume simulation controls via `POST /api/matches/:id/simulate`. |

## State & Realtime Architecture

### `AuthContext` (`client/src/context/AuthContext.jsx`)
- Stores the JWT in `sessionStorage` (`krikbuzz:auth_token`) rather than persistent `localStorage`.
- Restores user profile on load via `GET /api/auth/me`.
- Registers a global `401` handler on `apiClient.js` so expired or revoked tokens automatically clear client auth state.
- Backend RBAC (`requireAuth`, `requireRole`) remains authoritative for every protected mutation.

### `MatchRealtimeContext` (`client/src/context/MatchRealtimeContext.jsx`)
- Opens **one** `createMatchWebSocketClient` connection per active `matchId` across all match sub-routes (`/match/:matchId`, `/scorecard`, `/predictions`, `/leaderboard`).
- Tracks `krikbuzz:lastSeq:<matchId>` in `localStorage` for deterministic gap recovery (`GET /api/matches/:id/balls?since=<seq>`).
- Distributes `ball`, `commentary`, `leaderboard`, and `chat` WebSocket events to subscribed components without opening duplicate sockets.
- Refreshes authoritative scorecard state from PostgreSQL (`GET /api/matches/:id/scorecard`) on incoming deliveries rather than guessing scores or striker rotations on the client.

## Security & Data Integrity

- **No mock runtime data**: All scores, player names, commentary, chat messages, and leaderboard ranks come from PostgreSQL/Redis/Gemini via the backend APIs.
- **XSS safety**: All user-submitted chat text and AI answers are rendered via React JSX text nodes; `dangerouslySetInnerHTML` is never used.
- **No secrets in client**: `JWT_SECRET` and `GEMINI_API_KEY` are strictly server-side environment variables.

## Design System

- Dark stadium-inspired CSS variable palette (`client/src/styles/global.css`) with emerald (`#10b981`) accents, tabular numerals for scores/overs/run-rates, accessible `:focus-visible` outlines, and a sticky mobile bottom navigation bar below `768px`.

## Testing

- Unit & component tests use Vitest + React Testing Library + `jsdom` (`npm run test:frontend`).
