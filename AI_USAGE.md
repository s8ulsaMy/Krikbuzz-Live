# AI Usage Disclosure (`AI_USAGE.md`)

## Runtime AI Integration (Google Gemini)
- **SDK & API**: `@google/genai` (`3.12.0`), Gemini Interactions API (`store: false`, structured JSON `response_format`).
- **Configured Model**: `GEMINI_MODEL` (`gemini-helium`).
- **Fan Chat Moderation**: Classifies fan messages (`none`, `hate`, `harassment`, `threat`, `sexual`, `severe_abuse`, `other`) with fail-closed `503` protection.
- **Ball-by-Ball Commentary**: Asynchronous background worker generating one-line delivery-grounded commentary (`<= 180` chars) without blocking live ball broadcasts.
- **Grounded Ask the Match**: Allowlisted intent classification + placeholder-only answer templates backed by authoritative PostgreSQL aggregations and deterministic fallbacks.

## Development & Verification
- AI-assisted engineering was verified through automated unit tests, PostgreSQL + Redis integration tests, and live Gemini API integration tests (`test:chat:live`, `test:ai:live`).
