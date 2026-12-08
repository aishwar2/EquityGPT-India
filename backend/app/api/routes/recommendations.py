"""AI Stock Recommendations endpoints (Strong Buy, Buy, Hold, Reduce, Sell)."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Query

from app.api.deps import get_current_user, get_repo
from app.db.repository import MarketRepository
from app.services.scoring_engine import score_stock

router = APIRouter(prefix="/recommendations", tags=["AI Recommendations"], dependencies=[Depends(get_current_user)])


@router.get("", summary="List ranked AI stock recommendations")
def list_recommendations(
    rating: str | None = Query(
        default=None,
        description="Filter by rating: Strong Buy | Buy | Hold | Reduce | Sell",
    ),
    limit: int = Query(default=30, ge=1, le=100),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Return stocks ranked by composite AI recommendation score (Fundamental, Technical, Growth, Risk)."""
    stocks = repo.list_stocks(limit=200)
    scored_items: list[dict[str, Any]] = []
    for s in stocks:
        bd = score_stock(s)
        if rating and bd.rating.lower() != rating.strip().lower():
            continue
        scored_items.append(
            {
                **bd.to_dict(),
                "name": s["name"],
                "sector": s["sector"],
                "cmp": s["cmp"],
                "day_change_pct": s["day_change_pct"],
                "pe_ratio": s["pe_ratio"],
                "roe": s["roe"],
                "market_cap_cr": s["market_cap_cr"],
            }
        )

    scored_items.sort(key=lambda x: x["final_score"], reverse=True)
    return {
        "count": len(scored_items[:limit]),
        "items": scored_items[:limit],
    }
