"""Financial News Aggregation & AI Sentiment endpoints."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Query

from app.api.deps import get_current_user, get_repo
from app.db.repository import MarketRepository
from app.services.news_engine import NewsEngine

router = APIRouter(prefix="/news", tags=["News Engine"], dependencies=[Depends(get_current_user)])


@router.get("", summary="Today's live Indian market news with AI sentiment")
async def get_market_news(
    source: str | None = Query(default=None, description="Economic Times | Livemint | Business Standard | NSE News"),
    sentiment: str | None = Query(default=None, description="Bullish | Bearish | Neutral"),
    ticker: str | None = Query(default=None, description="Filter by related stock ticker"),
    refresh: bool = Query(default=False, description="Force refresh today's live RSS news"),
    limit: int = Query(default=25, ge=1, le=100),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Return today's AI-summarized market news, auto-refreshing daily from live Indian market RSS."""
    engine = NewsEngine(repo)
    await engine.ensure_todays_news(force=refresh)
    return engine.get_news_feed(source=source, sentiment=sentiment, ticker=ticker, limit=limit)
