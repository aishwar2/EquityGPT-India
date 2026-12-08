"""Security utilities: password hashing, JWT tokens, XSS sanitization, and CSRF protection."""

from __future__ import annotations

import hashlib
import hmac
import html
import re
import secrets
from datetime import UTC, datetime, timedelta
from typing import Any

import bcrypt
import jwt

from app.core.config import get_settings

_SCRIPT_TAG_RE = re.compile(r"<\s*script[^>]*>.*?<\s*/\s*script\s*>", re.IGNORECASE | re.DOTALL)
_HTML_TAG_RE = re.compile(r"<[^>]+>")
_JS_URI_RE = re.compile(r"(javascript|data|vbscript)\s*:", re.IGNORECASE)
_TICKER_RE = re.compile(r"^[A-Z0-9&.\-]{1,20}$")
_MARKET_SYMBOL_RE = re.compile(r"^[A-Z0-9&.\-]{1,24}$")
_VALID_EXCHANGES = {"AUTO", "NSE", "BSE", "MCX"}


def hash_password(password: str) -> str:
    """Hash a plaintext password using bcrypt with a fresh random salt."""
    if not password or len(password) < 8:
        raise ValueError("Password must be at least 8 characters long.")
    salt = bcrypt.gensalt(rounds=12)
    hashed = bcrypt.hashpw(password.encode("utf-8"), salt)
    return hashed.decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify a plaintext password against a stored bcrypt hash."""
    if not plain_password or not hashed_password:
        return False
    try:
        return bcrypt.checkpw(plain_password.encode("utf-8"), hashed_password.encode("utf-8"))
    except ValueError:
        return False


def create_access_token(
    subject: str | int,
    extra_claims: dict[str, Any] | None = None,
    expires_minutes: int | None = None,
) -> str:
    """Create a signed JWT access token."""
    settings = get_settings()
    expire_delta = timedelta(
        minutes=expires_minutes if expires_minutes is not None else settings.access_token_expire_minutes
    )
    now = datetime.now(UTC)
    payload: dict[str, Any] = {
        "sub": str(subject),
        "type": "access",
        "iat": now,
        "exp": now + expire_delta,
        "jti": secrets.token_hex(12),
    }
    if extra_claims:
        payload.update(extra_claims)
    return jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)


def create_refresh_token(subject: str | int) -> str:
    """Create a signed JWT refresh token."""
    settings = get_settings()
    now = datetime.now(UTC)
    payload: dict[str, Any] = {
        "sub": str(subject),
        "type": "refresh",
        "iat": now,
        "exp": now + timedelta(days=settings.refresh_token_expire_days),
        "jti": secrets.token_hex(16),
    }
    return jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)


def decode_token(token: str, expected_type: str = "access") -> dict[str, Any]:
    """Decode and validate a JWT token, checking signature, expiration, and token type."""
    settings = get_settings()
    payload = jwt.decode(
        token,
        settings.jwt_secret_key,
        algorithms=[settings.jwt_algorithm],
    )
    if payload.get("type") != expected_type:
        raise jwt.InvalidTokenError(f"Expected {expected_type} token.")
    return payload


def sanitize_text(value: str, max_length: int = 2000) -> str:
    """Strip unsafe scripts/HTML and normalize user-supplied text to prevent XSS."""
    cleaned = _SCRIPT_TAG_RE.sub("", value or "")
    cleaned = _HTML_TAG_RE.sub("", cleaned)
    cleaned = _JS_URI_RE.sub("", cleaned)
    cleaned = html.escape(cleaned.strip(), quote=True)
    return cleaned[:max_length]


def normalize_ticker(ticker: str) -> str:
    """Validate and normalize an Indian stock ticker symbol (e.g., RELIANCE, M&M, BAJAJ-AUTO)."""
    candidate = (ticker or "").strip().upper()
    if candidate.endswith(".NS") or candidate.endswith(".BO"):
        candidate = candidate[:-3]
    if not _TICKER_RE.match(candidate):
        raise ValueError("Invalid ticker symbol. Use 1-20 alphanumeric characters (A-Z, 0-9, &, ., -).")
    return candidate


def parse_symbol_and_exchange(raw_symbol: str, exchange: str | None = None) -> tuple[str, str]:
    """Parse ticker/commodity symbol and target exchange (AUTO | NSE | BSE | MCX)."""
    exch = (exchange or "AUTO").strip().upper()
    if exch not in _VALID_EXCHANGES:
        raise ValueError("Exchange must be one of AUTO, NSE, BSE, or MCX.")

    candidate = (raw_symbol or "").strip().upper()
    if ":" in candidate:
        prefix, rest = candidate.split(":", 1)
        if prefix in {"NSE", "BSE", "MCX"} and rest:
            exch = prefix
            candidate = rest.strip()

    if candidate.endswith(".NS"):
        exch = "NSE" if exch == "AUTO" else exch
        candidate = candidate[:-3]
    elif candidate.endswith(".BO"):
        exch = "BSE" if exch == "AUTO" else exch
        candidate = candidate[:-3]
    elif candidate.endswith(".MCX"):
        exch = "MCX" if exch == "AUTO" else exch
        candidate = candidate[:-4]

    if not _MARKET_SYMBOL_RE.match(candidate):
        raise ValueError("Invalid symbol. Use 1-24 valid characters (A-Z, 0-9, &, ., -).")
    return candidate, exch


def generate_csrf_token() -> str:
    """Generate an HMAC-signed CSRF token."""
    settings = get_settings()
    nonce = secrets.token_urlsafe(24)
    signature = hmac.new(
        settings.csrf_secret_key.encode("utf-8"),
        nonce.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    return f"{nonce}.{signature}"


def verify_csrf_token(token: str) -> bool:
    """Verify an HMAC-signed CSRF token in constant time."""
    if not token or "." not in token:
        return False
    nonce, provided_sig = token.split(".", 1)
    settings = get_settings()
    expected_sig = hmac.new(
        settings.csrf_secret_key.encode("utf-8"),
        nonce.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(provided_sig, expected_sig)
