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
    source: str | None = Query(
        default=None,
        description="Economic Times | Economic Times IPO | Livemint | CNBC TV18 | Hindu BusinessLine",
    ),
    sentiment: str | None = Query(default=None, description="Bullish | Bearish | Neutral"),
    ticker: str | None = Query(default=None, description="Filter by related stock ticker"),
    q: str | None = Query(default=None, description="Search keyword across headlines and summaries"),
    today_only: bool = Query(default=True, description="Prioritize today's IST articles"),
    refresh: bool = Query(default=False, description="Force refresh today's live RSS news"),
    limit: int = Query(default=40, ge=1, le=100),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Return today's AI-summarized market news, auto-refreshing daily from live Indian market RSS."""
    engine = NewsEngine(repo)
    await engine.ensure_todays_news(force=refresh)
    return engine.get_news_feed(
        source=source,
        sentiment=sentiment,
        ticker=ticker,
        limit=limit,
        today_only=today_only,
        search=q,
    )


@router.post("/sync", summary="Force sync live market RSS news")
async def sync_market_news(
    limit: int = Query(default=40, ge=1, le=100),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Refresh live market news immediately from all Indian RSS feeds."""
    engine = NewsEngine(repo)
    added = await engine.ensure_todays_news(force=True)
    feed = engine.get_news_feed(limit=limit)
    feed["added"] = len(added)
    return feed
