"""Live market data synchronization endpoints for NSE quotes, indices, and news."""

from __future__ import annotations

from typing import Any

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query

from app.api.deps import get_current_user, get_repo
from app.core.cache import get_cache
from app.core.config import get_settings
from app.core.security import normalize_ticker
from app.db.repository import MarketRepository
from app.services.live_market_sync import LiveMarketSyncService

router = APIRouter(prefix="/market", tags=["Live Market Sync"], dependencies=[Depends(get_current_user)])


@router.get("/sync-status", summary="Get live market synchronization status")
def get_sync_status() -> dict[str, Any]:
    """Return latest live market sync status and scheduler configuration."""
    settings = get_settings()
    cached = get_cache().get_json("live:sync_status")
    return {
        "auto_sync_enabled": settings.enable_live_market_sync,
        "live_rss_enabled": settings.enable_live_rss,
        "sync_interval_seconds": settings.live_sync_interval_seconds,
        "last_sync": cached,
    }


@router.post("/sync", summary="Trigger live NSE quote, index, and RSS news sync")
async def trigger_market_sync(
    include_news: bool = Query(default=True, description="Also fetch ET & Moneycontrol RSS news"),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Synchronize live NSE quotes, Indian indices, AI scores, and news from upstream feeds."""
    service = LiveMarketSyncService(repo)
    return await service.sync_all(include_news=include_news)


@router.post("/sync/{ticker}", summary="Sync live quote and technicals for a single stock")
async def trigger_single_stock_sync(
    ticker: str,
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Fetch live NSE price, 52W High/Low, 50/200-DMA, and RSI-14 for one ticker."""
    try:
        symbol = normalize_ticker(ticker)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    service = LiveMarketSyncService(repo)
    async with httpx.AsyncClient(
        timeout=6.0,
        headers={"User-Agent": "Mozilla/5.0 (compatible; MarketMitraAI/1.0)"},
    ) as client:
        try:
            updated = await service.sync_stock(symbol, client)
        except Exception as exc:
            raise HTTPException(status_code=502, detail=f"Upstream sync failed for {symbol}: {exc}") from exc

    if not updated:
        raise HTTPException(status_code=404, detail=f"Stock '{symbol}' not found.")

    get_cache().clear_prefix("stocks:")
    get_cache().delete("dashboard:overview")
    return {"status": "synced", "stock": updated}
