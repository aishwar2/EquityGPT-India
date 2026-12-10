"""Health check and system diagnostics endpoints."""

from __future__ import annotations

import httpx
from fastapi import APIRouter

from app.core.cache import get_cache
from app.core.config import get_settings
from app.db.session import get_db

router = APIRouter(tags=["System"])


@router.get("/health", summary="Service health check")
async def health_check() -> dict[str, str]:
    """Verify API, database, cache, and Ollama LLM availability."""
    settings = get_settings()
    db_status = "ok"
    try:
        get_db().execute_one("SELECT 1 AS ok")
    except Exception:
        db_status = "error"

    cache_backend = get_cache().backend_name

    ollama_status = "fallback-rag"
    try:
        async with httpx.AsyncClient(timeout=0.8) as client:
            resp = await client.get(f"{settings.ollama_base_url}/api/tags")
            if resp.status_code == 200:
                ollama_status = "connected"
    except Exception:
        pass

    return {
        "status": "healthy" if db_status == "ok" else "degraded",
        "service": settings.app_name,
        "version": settings.app_version,
        "database": db_status,
        "cache": cache_backend,
        "ollama": ollama_status,
        "gemini": "configured" if settings.gemini_api_key else "not-configured",
    }
