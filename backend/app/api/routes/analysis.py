"""Deep Stock Analysis endpoint combining fundamentals, technicals, financials, and AI score."""

from __future__ import annotations

import math
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query

from app.api.deps import get_current_user, get_repo
from app.core.cache import get_cache
from app.core.security import parse_symbol_and_exchange
from app.db.repository import MarketRepository
from app.services.live_market_sync import LiveMarketSyncService
from app.services.scoring_engine import score_stock

router = APIRouter(prefix="/analysis", tags=["Stock Analysis"], dependencies=[Depends(get_current_user)])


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

    prev_p = low_52w
    for idx, month in enumerate(months):
        if idx == len(months) - 1:
            price = cmp
        else:
            progress = idx / (len(months) - 1)
            wave = math.sin(progress * math.pi * 1.8 + (seed_hash % 5)) * amp * 0.45
            anchor = low_52w + (cmp - low_52w) * progress
            price = max(low_52w, min(high_52w, anchor + wave * (1 - progress * 0.6)))
        open_p = round(prev_p if idx > 0 else price * 0.985, 2)
        close_p = round(price, 2)
        wick = max(abs(close_p - open_p) * 0.45, price * 0.015)
        high_p = round(min(high_52w * 1.02, max(open_p, close_p) + wick), 2)
        low_p = round(max(low_52w * 0.98, min(open_p, close_p) - wick), 2)
        vol = int((900_000 + ((seed_hash * (idx + 3)) % 2_400_000)) * float(stock.get("volume_ratio", 1.0)))
        prev_p = close_p
        series.append(
            {
                "month": month,
                "price": close_p,
                "open": open_p,
                "high": high_p,
                "low": low_p,
                "close": close_p,
                "volume": vol,
                "dma_50": round(dma_50 * (0.94 + 0.06 * (idx / 11)), 2),
                "dma_200": round(dma_200 * (0.95 + 0.05 * (idx / 11)), 2),
                "mid_band": round(mid, 2),
            }
        )
    return series


@router.get("/{ticker}", summary="Full AI & Fundamental Stock Analysis across NSE, BSE, and MCX")
async def analyze_stock(
    ticker: str,
    exchange: str = Query(default="AUTO", description="Target exchange: AUTO | NSE | BSE | MCX"),
    refresh: bool = Query(default=False, description="Force live market quote & fundamentals refresh"),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Analyze any NSE, BSE, or MCX stock/commodity by ticker (e.g., RELIANCE, WIPRO, SUZLON, RELIANCE.BO, MCX, GOLD)."""
    try:
        symbol, target_exchange = parse_symbol_and_exchange(ticker, exchange)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    cache = get_cache()
    cache_key = f"analysis:{target_exchange}:{symbol}"
    if not refresh:
        cached = cache.get_json(cache_key)
        if cached is not None:
            return cached

    stock = repo.get_stock_by_ticker(symbol)
    financials: list[dict[str, Any]] = []
    live_history: list[dict[str, Any]] | None = cache.get_json(f"live:history:{symbol}")

    needs_live_fetch = (
        refresh
        or stock is None
        or (target_exchange != "AUTO" and str(stock.get("exchange", "NSE")).upper() != target_exchange)
    )

    if needs_live_fetch:
        service = LiveMarketSyncService(repo)
        try:
            stock, financials, fetched_history = await service.resolve_and_sync_instrument(
                symbol,
                exchange=target_exchange,
            )
            if fetched_history:
                live_history = fetched_history
        except LookupError as exc:
            if stock is None:
                raise HTTPException(status_code=404, detail=str(exc)) from exc
        except Exception as exc:
            if stock is None:
                raise HTTPException(
                    status_code=404,
                    detail=f"Could not resolve '{symbol}' on {target_exchange if target_exchange != 'AUTO' else 'NSE/BSE/MCX'}.",
                ) from exc

    assert stock is not None
    if not financials and stock.get("id"):
        financials = repo.get_financials(int(stock["id"]))

    breakdown = score_stock(stock)
    if stock.get("id") and (target_exchange == "AUTO" or str(stock.get("exchange", "NSE")).upper() == target_exchange):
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

    payload = {
        "stock": stock,
        "financials": financials,
        "recommendation": breakdown.to_dict(),
        "price_history": live_history or _build_price_history(stock),
        "related_news": related_news,
    }
    cache.set_json(cache_key, payload, ttl_seconds=60)
    return payload


@router.get("/{ticker}/intraday", summary="Live 1-min and 1-day intraday price chart for NSE, BSE, and MCX")
async def analyze_stock_intraday(
    ticker: str,
    exchange: str = Query(default="AUTO", description="Target exchange: AUTO | NSE | BSE | MCX"),
    timeframe: str = Query(default="1m", description="Intraday timeframe: 1m | 1D"),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Fetch live 1-minute or 1-day intraday candles and real-time quote in IST."""
    try:
        symbol, target_exchange = parse_symbol_and_exchange(ticker, exchange)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    service = LiveMarketSyncService(repo)
    try:
        return await service.fetch_intraday_chart(
            symbol,
            exchange=target_exchange,
            timeframe=timeframe,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Live intraday sync failed for {symbol}: {exc}") from exc
