"""Financial News Aggregation & AI Sentiment endpoints."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Query

from app.api.deps import get_repo
from app.db.repository import MarketRepository
from app.services.news_engine import NewsEngine

router = APIRouter(prefix="/news", tags=["News Engine"])


@router.get("", summary="Aggregated NSE, Moneycontrol & Economic Times news with AI sentiment")
def get_market_news(
    source: str | None = Query(default=None, description="NSE News | Moneycontrol | Economic Times"),
    sentiment: str | None = Query(default=None, description="Bullish | Bearish | Neutral"),
    ticker: str | None = Query(default=None, description="Filter by related stock ticker"),
    limit: int = Query(default=25, ge=1, le=100),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Return AI-summarized market news with Bullish/Bearish/Neutral sentiment highlights."""
    engine = NewsEngine(repo)
    return engine.get_news_feed(source=source, sentiment=sentiment, ticker=ticker, limit=limit)
