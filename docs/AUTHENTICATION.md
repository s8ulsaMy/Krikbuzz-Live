# Krikbuzz Live — Authentication & Authorization (`docs/AUTHENTICATION.md`)

## 1. Architecture & Flow

Authentication is implemented as a modular Express layer backed by PostgreSQL (`User` model via Prisma) and stateless HS256 JWTs with database-backed role verification:

```text
auth.routes.js -> auth.controller.js -> auth.service.js -> auth.repository.js -> PostgreSQL
                                                │
                                                ▼
                                     utils/password.js (bcryptjs)
                                     utils/jwt.js (HS256 JWT)
```

- **Signup (`POST /api/auth/signup`)**:
  - Validates `{ email, password, name }` with a strict Zod schema (rejecting unknown fields such as `role`).
  - Trims and normalizes `email` to lowercase; trims `name`; preserves `password` untrimmed.
  - Enforces minimum 8 characters and bcrypt's 72-byte UTF-8 input limit.
  - Hashes the password with `bcryptjs` (cost factor `12`).
  - Inserts the user with `role: FAN` (PostgreSQL unique index on `email` prevents concurrent duplicates, returning HTTP `409`).
  - Returns HTTP `201` with `{ token, user }` where `user.role` is `"fan"`.

- **Login (`POST /api/auth/login`)**:
  - Validates `{ email, password }`, normalizes `email` to lowercase.
  - Compares password via `bcryptjs.compare`.
  - Returns generic HTTP `401` (`"Invalid email or password"`) on unknown email or wrong password.
  - Returns HTTP `200` with `{ token, user }`.

- **Current User (`GET /api/auth/me`)**:
  - Protected by `requireAuth`.
  - Returns HTTP `200` with `{ user }` (never `passwordHash`).

---

## 2. Password Hashing

- Library: `bcryptjs` (`3.0.3`), asynchronous `hash` / `compare`.
- Cost factor: `12`.
- Maximum input length: `72` UTF-8 bytes (enforced before hashing and comparison).
- `passwordHash` is never returned in API responses or logged.

---

## 3. JWT Structure & Verification

- Algorithm: `HS256` explicitly enforced on both signing (`algorithm: 'HS256'`) and verification (`algorithms: ['HS256']`).
- Claims: `sub` (user ID), `iss` (`JWT_ISSUER`), `aud` (`JWT_AUDIENCE`), `iat`, `exp` (`JWT_EXPIRES_IN`, default `1h`).
- Secret validation: Production startup (and all token operations) fail if `JWT_SECRET` is missing, shorter than 32 characters, or matches a known placeholder.
- Passwords are never included in JWT payloads.

---

## 4. Database-Backed Role Enforcement

- `requireAuth` extracts `Authorization: Bearer <token>`, verifies the JWT signature and claims, and queries PostgreSQL for the user by `sub`.
- Deleted or unavailable accounts are rejected with HTTP `401`.
- `requireRole('ADMIN')` / `requireRole('FAN')` checks the current database-backed `User.role` (not a static token claim), so demoting an admin takes effect immediately. Insufficient permissions return HTTP `403`.

---

## 5. Admin Bootstrap (`npm run admin:create`)

- Administrators are never seeded automatically on startup and cannot self-register via `/api/auth/signup`.
- Run `npm run admin:create` with `ADMIN_EMAIL`, `ADMIN_PASSWORD` (min 12 chars), and `ADMIN_NAME` in `.env` (or environment).
- Repeated runs are safe (no duplicate admin created).
- If `ADMIN_EMAIL` already belongs to a `FAN` account, the script aborts and refuses silent promotion.
