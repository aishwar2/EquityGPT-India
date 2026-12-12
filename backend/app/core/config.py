"""Core configuration for MarketMitra AI."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parents[2]


def _load_dotenv_file(env_path: Path) -> None:
    """Load supported local API settings without altering DB/Docker environment defaults."""
    if not env_path.is_file():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        if not key.startswith(("GEMINI_", "ZERODHA_")):
            continue
        value = value.strip().strip('"').strip("'")
        if key not in os.environ:
            os.environ[key] = value


if not os.getenv("PYTEST_CURRENT_TEST"):
    _load_dotenv_file(BASE_DIR.parent / ".env")


@dataclass(frozen=True)
class Settings:
    """Application settings loaded from environment variables with safe defaults."""

    app_name: str = os.getenv("APP_NAME", "MarketMitra AI")
    app_version: str = os.getenv("APP_VERSION", "1.0.0")
    environment: str = os.getenv("ENVIRONMENT", "development")
    debug: bool = os.getenv("DEBUG", "false").lower() == "true"
    api_prefix: str = "/api/v1"

    # Database: PostgreSQL in production/Docker, SQLite fallback locally
    database_url: str = os.getenv(
        "DATABASE_URL",
        f"sqlite:///{BASE_DIR / 'marketmitra.db'}",
    )

    # Redis Cache
    redis_url: str = os.getenv("REDIS_URL", "redis://localhost:6379/0")
    cache_ttl_seconds: int = int(os.getenv("CACHE_TTL_SECONDS", "300"))

    # Security & Auth
    jwt_secret_key: str = os.getenv(
        "JWT_SECRET_KEY",
        "marketmitra-dev-secret-change-in-production-9f8e7d6c5b4a",
    )
    jwt_algorithm: str = os.getenv("JWT_ALGORITHM", "HS256")
    access_token_expire_minutes: int = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "60"))
    refresh_token_expire_days: int = int(os.getenv("REFRESH_TOKEN_EXPIRE_DAYS", "7"))
    csrf_secret_key: str = os.getenv(
        "CSRF_SECRET_KEY",
        "marketmitra-csrf-secret-change-in-production-1a2b3c4d",
    )

    # Google OAuth 2.0
    google_client_id: str = os.getenv("GOOGLE_CLIENT_ID", "")
    google_client_secret: str = os.getenv("GOOGLE_CLIENT_SECRET", "")
    google_redirect_uri: str = os.getenv(
        "GOOGLE_REDIRECT_URI",
        "http://localhost:3000/auth/google/callback",
    )

    # Ollama & Gemini AI Engine
    ollama_base_url: str = os.getenv("OLLAMA_BASE_URL", "http://localhost:11434")
    ollama_default_model: str = os.getenv("OLLAMA_DEFAULT_MODEL", "llama3.2")
    ollama_fallback_model: str = os.getenv("OLLAMA_FALLBACK_MODEL", "qwen2.5")
    ollama_timeout_seconds: float = float(os.getenv("OLLAMA_TIMEOUT_SECONDS", "12.0"))
    gemini_api_key: str = os.getenv("GEMINI_API_KEY", "")
    gemini_model: str = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
    gemini_timeout_seconds: float = float(os.getenv("GEMINI_TIMEOUT_SECONDS", "20.0"))

    # Zerodha Kite Connect (all secrets remain server-side)
    zerodha_api_key: str = os.getenv("ZERODHA_API_KEY", "")
    zerodha_api_secret: str = os.getenv("ZERODHA_API_SECRET", "")
    zerodha_redirect_uri: str = os.getenv("ZERODHA_REDIRECT_URI", "")
    zerodha_frontend_url: str = os.getenv("ZERODHA_FRONTEND_URL", "http://localhost:3000")
    zerodha_token_encryption_key: str = os.getenv("ZERODHA_TOKEN_ENCRYPTION_KEY", "")

    # Rate Limiting
    rate_limit_requests: int = int(os.getenv("RATE_LIMIT_REQUESTS", "120"))
    rate_limit_window_seconds: int = int(os.getenv("RATE_LIMIT_WINDOW_SECONDS", "60"))

    # CORS
    cors_origins: list[str] = field(
        default_factory=lambda: [
            origin.strip()
            for origin in os.getenv(
                "CORS_ORIGINS",
                "http://localhost:3000,http://127.0.0.1:3000,http://frontend:3000",
            ).split(",")
            if origin.strip()
        ]
    )
    cors_origin_regex: str = os.getenv(
        "CORS_ORIGIN_REGEX",
        r"https://.*\.(vercel\.app|onrender\.com)",
    )

    # Live Market Data & News RSS Feeds
    enable_live_market_sync: bool = os.getenv("ENABLE_LIVE_MARKET_SYNC", "false").lower() == "true"
    live_sync_interval_seconds: int = int(os.getenv("LIVE_SYNC_INTERVAL_SECONDS", "300"))
    yahoo_finance_base_url: str = os.getenv(
        "YAHOO_FINANCE_BASE_URL",
        "https://query1.finance.yahoo.com/v8/finance/chart",
    )
    enable_live_rss: bool = os.getenv("ENABLE_LIVE_RSS", "false").lower() == "true"

    # SMTP Email Delivery for Registration OTP
    smtp_host: str = os.getenv("SMTP_HOST", "")
    smtp_port: int = int(os.getenv("SMTP_PORT", "587"))
    smtp_user: str = os.getenv("SMTP_USER", "")
    smtp_password: str = os.getenv("SMTP_PASSWORD", "")
    smtp_from: str = os.getenv("SMTP_FROM", os.getenv("SMTP_USER", "noreply@marketmitra.ai"))
    smtp_use_tls: bool = os.getenv("SMTP_USE_TLS", "true").lower() == "true"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached application settings."""
    return Settings()
