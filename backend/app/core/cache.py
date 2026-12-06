"""Redis cache wrapper with automatic thread-safe in-memory TTL fallback."""

from __future__ import annotations

import json
import threading
import time
from typing import Any

from app.core.config import get_settings


class CacheManager:
    """Unified cache abstraction backed by Redis when available, or in-memory TTL store."""

    def __init__(self, redis_url: str | None = None) -> None:
        settings = get_settings()
        self.redis_url = redis_url or settings.redis_url
        self._memory_store: dict[str, tuple[float, str]] = {}
        self._lock = threading.Lock()
        self._redis_client: Any = None
        self._backend_name = "memory"
        self._init_redis()

    def _init_redis(self) -> None:
        try:
            import redis  # type: ignore[import-not-found]

            client = redis.Redis.from_url(
                self.redis_url,
                decode_responses=True,
                socket_connect_timeout=0.5,
                socket_timeout=0.5,
            )
            client.ping()
            self._redis_client = client
            self._backend_name = "redis"
        except Exception:
            self._redis_client = None
            self._backend_name = "memory"

    @property
    def backend_name(self) -> str:
        """Return active cache backend ('redis' or 'memory')."""
        return self._backend_name

    def get_json(self, key: str) -> Any | None:
        """Fetch a JSON-serialized value from cache if present and unexpired."""
        if self._redis_client is not None:
            try:
                raw = self._redis_client.get(key)
                return json.loads(raw) if raw is not None else None
            except Exception:
                pass

        with self._lock:
            entry = self._memory_store.get(key)
            if not entry:
                return None
            expires_at, raw = entry
            if time.monotonic() > expires_at:
                self._memory_store.pop(key, None)
                return None
            return json.loads(raw)

    def set_json(self, key: str, value: Any, ttl_seconds: int | None = None) -> None:
        """Store a JSON-serializable value in cache with a TTL."""
        ttl = ttl_seconds if ttl_seconds is not None else get_settings().cache_ttl_seconds
        serialized = json.dumps(value, default=str)
        if self._redis_client is not None:
            try:
                self._redis_client.setex(key, ttl, serialized)
                return
            except Exception:
                pass

        with self._lock:
            self._memory_store[key] = (time.monotonic() + ttl, serialized)

    def delete(self, key: str) -> None:
        """Remove a key from cache."""
        if self._redis_client is not None:
            try:
                self._redis_client.delete(key)
            except Exception:
                pass
        with self._lock:
            self._memory_store.pop(key, None)

    def clear_prefix(self, prefix: str) -> None:
        """Invalidate all keys matching a prefix."""
        if self._redis_client is not None:
            try:
                keys = list(self._redis_client.scan_iter(match=f"{prefix}*"))
                if keys:
                    self._redis_client.delete(*keys)
            except Exception:
                pass
        with self._lock:
            for k in [key for key in self._memory_store if key.startswith(prefix)]:
                self._memory_store.pop(k, None)


_cache_instance: CacheManager | None = None


def get_cache() -> CacheManager:
    """Return singleton CacheManager instance."""
    global _cache_instance
    if _cache_instance is None:
        _cache_instance = CacheManager()
    return _cache_instance
