"""Indian Mutual Funds endpoints backed by live AMFI / MFAPI.in NAV data."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query

from app.api.deps import get_current_user
from app.services.mutual_funds_engine import MutualFundsEngine

router = APIRouter(prefix="/mutual-funds", tags=["Mutual Funds"], dependencies=[Depends(get_current_user)])


@router.get("", summary="List curated Indian Direct-Growth Mutual Funds with live NAV & CAGR returns")
async def list_mutual_funds(
    category: str | None = Query(default=None, description="Filter by category (Flexi Cap, Large Cap, Mid Cap, Small Cap, Index, ELSS, Hybrid, Gold, Debt & Liquid)"),
    q: str | None = Query(default=None, description="Search by scheme name, AMC, or category"),
    refresh: bool = Query(default=False, description="Force refresh live AMFI NAVs"),
) -> dict[str, Any]:
    """Return top Indian Direct-Growth mutual funds enriched with live AMFI NAVs and trailing CAGRs."""
    return await MutualFundsEngine().list_curated_funds(category=category, q=q, refresh=refresh)


@router.get("/search", summary="Search 40,000+ AMFI mutual fund schemes live")
async def search_mutual_funds(
    q: str = Query(..., min_length=2, max_length=80, description="Scheme name or AMC keyword"),
    limit: int = Query(default=20, ge=1, le=50),
) -> dict[str, Any]:
    """Search across all AMFI mutual fund schemes via live MFAPI."""
    items = await MutualFundsEngine().search_schemes(q, limit=limit)
    return {"count": len(items), "query": q, "items": items}


@router.get("/{scheme_code}", summary="Get live NAV history, trailing returns, and SIP stats for an AMFI scheme")
async def get_mutual_fund_detail(scheme_code: int) -> dict[str, Any]:
    """Return full NAV history, 1M/3M/6M/1Y/3Y/5Y returns, volatility, drawdown, and 3Y SIP simulation."""
    try:
        return await MutualFundsEngine().fetch_scheme_detail(scheme_code, include_history=True)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
