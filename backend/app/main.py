"""FastAPI application entrypoint for MarketMitra AI."""

from __future__ import annotations

import asyncio
import os
from contextlib import asynccontextmanager, suppress
from typing import AsyncIterator

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import (
    admin,
    analysis,
    auth,
    chat,
    health,
    ipo,
    market,
    mutual_funds,
    news,
    portfolio,
    recommendations,
    scanner,
    stocks,
    watchlist,
    zerodha,
)
from app.core.config import get_settings
from app.core.middleware import CSRFMiddleware, RateLimitMiddleware, SecurityHeadersMiddleware
from app.db.repository import MarketRepository
from app.db.seed import seed_database
from app.db.session import get_db
from app.services.alert_service import run_due_eod_watchlist_alerts
from app.services.ipo_engine import LiveIPOSyncEngine
from app.services.live_market_sync import LiveMarketSyncService
from app.services.news_engine import NewsEngine


async def _background_sync_loop(interval_seconds: int) -> None:
    """Periodically sync live NSE quotes, indices, and RSS news when enabled."""
    service = LiveMarketSyncService(MarketRepository(get_db()))
    while True:
        with suppress(Exception):
            await service.sync_all(include_news=get_settings().enable_live_rss)
        await asyncio.sleep(max(interval_seconds, 60))


async def _background_news_loop(interval_seconds: int = 1800) -> None:
    """Ensure today's live market indices, news, and IPOs/GMP shifts stay fresh."""
    repo = MarketRepository(get_db())
    news_engine = NewsEngine(repo)
    ipo_engine = LiveIPOSyncEngine(repo)
    sync_service = LiveMarketSyncService(repo)
    while True:
        with suppress(Exception):
            await sync_service.refresh_indices()
        with suppress(Exception):
            await news_engine.ensure_todays_news(force=True)
        with suppress(Exception):
            await ipo_engine.ensure_todays_ipos(force=True)
        await asyncio.sleep(max(interval_seconds, 300))


async def _background_eod_alerts_loop(interval_seconds: int = 900) -> None:
    """Dispatch End-of-Day watchlist performance alerts at each user's configured IST time."""
    repo = MarketRepository(get_db())
    while True:
        with suppress(Exception):
            await run_due_eod_watchlist_alerts(repo)
        await asyncio.sleep(max(interval_seconds, 300))


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Initialize schema, seed initial dataset, and start optional live sync loop."""
    db = get_db()
    seed_database(db)
    settings = get_settings()
    sync_task: asyncio.Task[None] | None = None
    news_task: asyncio.Task[None] | None = None
    alerts_task: asyncio.Task[None] | None = None
    if settings.enable_live_market_sync:
        sync_task = asyncio.create_task(_background_sync_loop(settings.live_sync_interval_seconds))
    if not os.getenv("PYTEST_CURRENT_TEST"):
        news_task = asyncio.create_task(_background_news_loop(3600))
        alerts_task = asyncio.create_task(_background_eod_alerts_loop(900))
    try:
        yield
    finally:
        for task in (sync_task, news_task, alerts_task):
            if task is not None:
                task.cancel()
                with suppress(asyncio.CancelledError):
                    await task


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
        admin,
        stocks,
        analysis,
        portfolio,
        ipo,
        watchlist,
        recommendations,
        scanner,
        news,
        mutual_funds,
        chat,
        market,
        zerodha,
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
