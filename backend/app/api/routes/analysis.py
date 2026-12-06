"""Deep Stock Analysis endpoint combining fundamentals, technicals, financials, and AI score."""

from __future__ import annotations

import math
from typing import Any

from fastapi import APIRouter, Depends, HTTPException

from app.api.deps import get_repo
from app.core.cache import get_cache
from app.core.security import normalize_ticker
from app.db.repository import MarketRepository
from app.services.scoring_engine import score_stock

router = APIRouter(prefix="/analysis", tags=["Stock Analysis"])


def _build_price_history(stock: dict[str, Any]) -> list[dict[str, Any]]:
    """Generate a deterministic 12-month price trajectory anchored to 52W Low, High, DMA, and CMP."""
    cmp = float(stock["cmp"])
    low_52w = float(stock["low_52w"])
    high_52w = float(stock["high_52w"])
    dma_50 = float(stock["dma_50"])
    dma_200 = float(stock["dma_200"])
    months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

    seed_hash = sum(ord(ch) for ch in stock["ticker"])
    series: list[dict[str, Any]] = []
    mid = (low_52w + high_52w) / 2.0
    amp = max((high_52w - low_52w) * 0.35, 1.0)

    for idx, month in enumerate(months):
        if idx == len(months) - 1:
            price = cmp
        else:
            progress = idx / (len(months) - 1)
            wave = math.sin(progress * math.pi * 1.8 + (seed_hash % 5)) * amp * 0.45
            anchor = low_52w + (cmp - low_52w) * progress
            price = max(low_52w, min(high_52w, anchor + wave * (1 - progress * 0.6)))
        series.append(
            {
                "month": month,
                "price": round(price, 2),
                "dma_50": round(dma_50 * (0.94 + 0.06 * (idx / 11)), 2),
                "dma_200": round(dma_200 * (0.95 + 0.05 * (idx / 11)), 2),
                "mid_band": round(mid, 2),
            }
        )
    return series


@router.get("/{ticker}", summary="Full AI & Fundamental Stock Analysis")
def analyze_stock(ticker: str, repo: MarketRepository = Depends(get_repo)) -> dict[str, Any]:
    """Analyze any NSE/BSE stock by ticker (e.g., RELIANCE, TCS, INFY, TATAMOTORS)."""
    try:
        symbol = normalize_ticker(ticker)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    cache = get_cache()
    cache_key = f"analysis:{symbol}"
    cached = cache.get_json(cache_key)
    if cached is not None:
        return cached

    stock = repo.get_stock_by_ticker(symbol)
    if not stock:
        raise HTTPException(status_code=404, detail=f"Stock '{symbol}' not found in MarketMitra universe.")

    financials = repo.get_financials(int(stock["id"]))
    breakdown = score_stock(stock)
    repo.upsert_recommendation(
        stock_id=int(stock["id"]),
        ticker=breakdown.ticker,
        fundamental_score=breakdown.fundamental_score,
        technical_score=breakdown.technical_score,
        growth_score=breakdown.growth_score,
        risk_score=breakdown.risk_score,
        final_score=breakdown.final_score,
        rating=breakdown.rating,
        signal=breakdown.signal,
        reasons=breakdown.reasons,
    )
    related_news = repo.list_news(ticker=symbol, limit=5)
    live_history = cache.get_json(f"live:history:{symbol}")

    payload = {
        "stock": stock,
        "financials": financials,
        "recommendation": breakdown.to_dict(),
        "price_history": live_history or _build_price_history(stock),
        "related_news": related_news,
    }
    cache.set_json(cache_key, payload, ttl_seconds=60)
    return payload
