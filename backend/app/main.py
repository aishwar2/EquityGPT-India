"""FastAPI application entrypoint for MarketMitra AI."""

from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager, suppress
from typing import AsyncIterator

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import (
    analysis,
    auth,
    chat,
    health,
    ipo,
    market,
    news,
    portfolio,
    recommendations,
    scanner,
    stocks,
    watchlist,
)
from app.core.config import get_settings
from app.core.middleware import CSRFMiddleware, RateLimitMiddleware, SecurityHeadersMiddleware
from app.db.repository import MarketRepository
from app.db.seed import seed_database
from app.db.session import get_db
from app.services.live_market_sync import LiveMarketSyncService


async def _background_sync_loop(interval_seconds: int) -> None:
    """Periodically sync live NSE quotes, indices, and RSS news when enabled."""
    service = LiveMarketSyncService(MarketRepository(get_db()))
    while True:
        with suppress(Exception):
            await service.sync_all(include_news=get_settings().enable_live_rss)
        await asyncio.sleep(max(interval_seconds, 60))


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Initialize schema, seed initial dataset, and start optional live sync loop."""
    db = get_db()
    seed_database(db)
    settings = get_settings()
    sync_task: asyncio.Task[None] | None = None
    if settings.enable_live_market_sync:
        sync_task = asyncio.create_task(_background_sync_loop(settings.live_sync_interval_seconds))
    try:
        yield
    finally:
        if sync_task is not None:
            sync_task.cancel()
            with suppress(asyncio.CancelledError):
                await sync_task


def create_app() -> FastAPI:
    """Construct and configure the MarketMitra AI FastAPI application."""
    settings = get_settings()

    app = FastAPI(
        title="MarketMitra AI API",
        description=(
            "Enterprise-grade AI-powered Indian Stock Market Analysis Platform API. "
            "Provides NSE/BSE stock fundamentals, quantitative scoring, portfolio CSV analytics, "
            "IPO GMP & risk ratings, market scanning, AI news sentiment, and Ollama-backed advisor chat."
        ),
        version=settings.app_version,
        docs_url="/docs",
        redoc_url="/redoc",
        openapi_url="/openapi.json",
        lifespan=lifespan,
    )

    # Security & Rate-limiting middleware
    app.add_middleware(CSRFMiddleware)
    app.add_middleware(RateLimitMiddleware)
    app.add_middleware(SecurityHeadersMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_origin_regex=settings.cors_origin_regex,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-CSRF-Token"],
    )

    api_v1 = APIRouter(prefix=settings.api_prefix)
    for route_module in (
        health,
        auth,
        stocks,
        analysis,
        portfolio,
        ipo,
        watchlist,
        recommendations,
        scanner,
        news,
        chat,
        market,
    ):
        api_v1.include_router(route_module.router)
        # Also expose direct paths (/stocks, /analysis, /portfolio, /ipo, /watchlist, /recommendations, /chat)
        app.include_router(route_module.router, include_in_schema=False)

    app.include_router(api_v1)

    @app.get("/", tags=["System"], summary="API Root")
    def root() -> dict[str, str]:
        return {
            "name": settings.app_name,
            "version": settings.app_version,
            "docs": "/docs",
            "health": "/api/v1/health",
        }

    return app


app = create_app()
