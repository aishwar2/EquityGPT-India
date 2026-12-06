"""Watchlist endpoints for tracking saved stocks, price changes, and 52-week high/low."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException

from app.api.deps import get_effective_user, get_repo
from app.core.security import normalize_ticker, sanitize_text
from app.db.repository import MarketRepository
from app.schemas.market import WatchlistAddRequest
from app.services.scoring_engine import score_stock

router = APIRouter(prefix="/watchlist", tags=["Watchlist"])


def _enrich_watchlist(items: list[dict[str, Any]], repo: MarketRepository) -> list[dict[str, Any]]:
    enriched: list[dict[str, Any]] = []
    for row in items:
        stock = repo.get_stock_by_ticker(row["ticker"])
        if stock:
            sc = score_stock(stock)
            low = float(stock["low_52w"])
            high = float(stock["high_52w"])
            cmp = float(stock["cmp"])
            range_pct = round(((cmp - low) / max(high - low, 1.0)) * 100.0, 1)
            enriched.append(
                {
                    **row,
                    "day_change": round(cmp - float(stock["prev_close"]), 2),
                    "range_52w_pct": max(0.0, min(100.0, range_pct)),
                    "ai_score": sc.final_score,
                    "ai_rating": sc.rating,
                }
            )
        else:
            enriched.append(row)
    return enriched


@router.get("", summary="Get user's saved watchlist")
def get_watchlist(
    user: dict[str, Any] = Depends(get_effective_user),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """List saved stocks with live price changes, 52W High/Low range, and AI rating."""
    items = repo.list_watchlist(int(user["id"]))
    return {"count": len(items), "items": _enrich_watchlist(items, repo)}


@router.post("", summary="Add or update a stock in watchlist")
def add_watchlist_item(
    payload: WatchlistAddRequest,
    user: dict[str, Any] = Depends(get_effective_user),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Save a stock ticker to the watchlist."""
    try:
        symbol = normalize_ticker(payload.ticker)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    stock = repo.get_stock_by_ticker(symbol)
    if not stock:
        raise HTTPException(status_code=404, detail=f"Stock '{symbol}' not found.")

    clean_notes = sanitize_text(payload.notes, max_length=255)
    items = repo.add_to_watchlist(int(user["id"]), symbol, payload.target_price, clean_notes)
    return {"count": len(items), "items": _enrich_watchlist(items, repo)}


@router.delete("/{ticker}", summary="Remove a stock from watchlist")
def remove_watchlist_item(
    ticker: str,
    user: dict[str, Any] = Depends(get_effective_user),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Remove a stock ticker from the user's watchlist."""
    try:
        symbol = normalize_ticker(ticker)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    items = repo.remove_from_watchlist(int(user["id"]), symbol)
    return {"count": len(items), "items": _enrich_watchlist(items, repo)}
