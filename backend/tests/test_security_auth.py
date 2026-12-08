"""Security tests: bcrypt password hashing, JWT validation, XSS sanitization, CSRF, and rate limiting."""

from __future__ import annotations

import unittest

import jwt

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.cache import CacheManager
from app.core.middleware import RateLimitMiddleware
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    generate_csrf_token,
    hash_password,
    normalize_ticker,
    parse_symbol_and_exchange,
    sanitize_text,
    verify_csrf_token,
    verify_password,
)


class TestSecurityUtils(unittest.TestCase):
    def test_bcrypt_password_hashing_and_verification(self) -> None:
        hashed = hash_password("StrongPass@2026")
        self.assertNotEqual(hashed, "StrongPass@2026")
        self.assertTrue(verify_password("StrongPass@2026", hashed))
        self.assertFalse(verify_password("WrongPass@2026", hashed))
        with self.assertRaises(ValueError):
            hash_password("short")

    def test_jwt_access_and_refresh_tokens(self) -> None:
        access = create_access_token(42, {"email": "test@marketmitra.ai"})
        decoded = decode_token(access, expected_type="access")
        self.assertEqual(decoded["sub"], "42")
        self.assertEqual(decoded["email"], "test@marketmitra.ai")

        refresh = create_refresh_token(42)
        with self.assertRaises(jwt.InvalidTokenError):
            decode_token(refresh, expected_type="access")
        decoded_ref = decode_token(refresh, expected_type="refresh")
        self.assertEqual(decoded_ref["sub"], "42")

    def test_xss_sanitization_and_ticker_validation(self) -> None:
        dirty = "<script>alert('xss')</script><b>Reliance</b> javascript:void(0)"
        cleaned = sanitize_text(dirty)
        self.assertNotIn("<script>", cleaned)
        self.assertNotIn("javascript:", cleaned.lower())

        self.assertEqual(normalize_ticker("reliance.ns"), "RELIANCE")
        self.assertEqual(normalize_ticker("M&M"), "M&M")
        self.assertEqual(parse_symbol_and_exchange("RELIANCE.BO"), ("RELIANCE", "BSE"))
        self.assertEqual(parse_symbol_and_exchange("NSE:WIPRO"), ("WIPRO", "NSE"))
        self.assertEqual(parse_symbol_and_exchange("MCX:GOLD"), ("GOLD", "MCX"))
        self.assertEqual(parse_symbol_and_exchange("500325", "BSE"), ("500325", "BSE"))
        with self.assertRaises(ValueError):
            normalize_ticker("RELIANCE; DROP TABLE stocks;--")
        with self.assertRaises(ValueError):
            parse_symbol_and_exchange("WIPRO", "INVALID")

    def test_csrf_token_generation_and_verification(self) -> None:
        token = generate_csrf_token()
        self.assertTrue(verify_csrf_token(token))
        self.assertFalse(verify_csrf_token(token + "tamper"))
        self.assertFalse(verify_csrf_token("invalid"))

    def test_cache_manager_ttl_and_prefix_clear(self) -> None:
        cache = CacheManager(redis_url="redis://127.0.0.1:1/0")
        cache.set_json("stocks:test1", {"ok": True}, ttl_seconds=60)
        self.assertEqual(cache.get_json("stocks:test1"), {"ok": True})
        cache.clear_prefix("stocks:")
        self.assertIsNone(cache.get_json("stocks:test1"))
        cache.set_json("expired:key", {"x": 1}, ttl_seconds=-1)
        self.assertIsNone(cache.get_json("expired:key"))

    def test_rate_limiter_triggers_429(self) -> None:
        mini = FastAPI()
        mini.add_middleware(RateLimitMiddleware, max_requests=2, window_seconds=60)

        @mini.get("/ping")
        def ping():
            return {"pong": True}

        client = TestClient(mini)
        self.assertEqual(client.get("/ping").status_code, 200)
        self.assertEqual(client.get("/ping").status_code, 200)
        blocked = client.get("/ping")
        self.assertEqual(blocked.status_code, 429)


if __name__ == "__main__":
    unittest.main()
