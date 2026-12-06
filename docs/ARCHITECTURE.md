# MarketMitra AI — System Architecture

## 1. High-Level Architecture

MarketMitra AI is structured as a decoupled full-stack fintech platform:

- **Presentation Layer (`frontend/`)**: Next.js 15 App Router, React 19, TypeScript, Tailwind CSS, Shadcn-style UI primitives, Framer Motion transitions, Recharts interactive charts, and Zustand persistent client state.
- **API & Domain Layer (`backend/app/`)**: FastAPI with OpenAPI/Swagger (`/docs`), Pydantic v2 validation, and clean service engines (`scoring_engine`, `portfolio_engine`, `ipo_engine`, `scanner_engine`, `news_engine`, `ai_advisor`).
- **Persistence Layer (`backend/app/db/` & `backend/migrations/`)**: PostgreSQL 16 (via SQLAlchemy + Alembic + `001_init.sql`) with a built-in SQLite adapter for zero-dependency local testing.
- **Cache & Rate Limiting**: Redis 7 TTL cache with automatic in-memory fallback + sliding-window IP rate limiter.
- **Local AI Runtime**: Ollama serving `llama3.2` and `qwen2.5`, grounded by live database RAG context and deterministic fallback responses.

## 2. Quantitative AI Scoring Formula

Each stock is scored across four quantitative dimensions on a `0–100` scale:

```text
Final Score = 0.35 * Fundamental Score
            + 0.25 * Growth Score
            + 0.20 * Technical Score
            + 0.20 * (100 - Risk Score)
```

| Composite Score | Rating | Action Signal |
|---|---|---|
| `>= 76` | **Strong Buy** | `BUY` |
| `63 – 75.99` | **Buy** | `BUY` |
| `47 – 62.99` | **Hold** | `HOLD` |
| `34 – 46.99` | **Reduce** | `SELL` |
| `< 34` | **Sell** | `SELL` |

## 3. Security Architecture

- **Authentication**: Short-lived JWT access tokens + rotating refresh tokens (`PyJWT`) + Google OAuth 2.0 handshake.
- **Passwords**: `bcrypt` (12 salt rounds).
- **SQL Injection Defense**: Strict parameterized queries (`%s` / `?`) across every repository call.
- **XSS & Header Hardening**: HTML/script stripping (`sanitize_text`) + `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `HSTS`.
- **CSRF Defense**: HMAC-SHA256 signed double-submit CSRF tokens (`X-CSRF-Token` verified against `csrf_token` cookie).
- **Rate Limiting**: Sliding-window per-IP throttle returning `429` with `X-RateLimit-*` headers.
