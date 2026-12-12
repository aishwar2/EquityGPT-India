"""Indian Mutual Funds endpoints backed by live AMFI / MFAPI.in NAV data."""

from __future__ import annotations

import asyncio
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query

from app.api.deps import get_current_user
from app.core.cache import get_cache
from app.schemas.market import MutualFundNavRefreshRequest, MutualFundPurchaseNavRequest
from app.services.mutual_funds_engine import (
    CURATED_FUNDS,
    MF_NAV_CACHE_TTL_SECONDS,
    MutualFundsEngine,
)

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


@router.post("/purchase-nav", summary="Resolve a purchase date to the next available AMFI NAV")
async def resolve_purchase_nav(payload: MutualFundPurchaseNavRequest) -> dict[str, Any]:
    try:
        return await MutualFundsEngine().resolve_purchase_nav(
            payload.scheme_code,
            payload.invested_on,
            payload.amount,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/refresh", summary="Bust AMFI NAV caches and refresh curated and tracked schemes")
async def refresh_mutual_fund_navs(
    payload: MutualFundNavRefreshRequest,
) -> dict[str, Any]:
    engine = MutualFundsEngine()
    cache = get_cache()
    cache.clear_prefix("mf:detail:")
    cache.delete("mf:curated_list")
    scheme_codes = sorted(
        set(payload.scheme_codes)
        | {int(fund["scheme_code"]) for fund in CURATED_FUNDS}
    )
    semaphore = asyncio.Semaphore(6)

    async def fetch_one(scheme_code: int) -> dict[str, Any]:
        async with semaphore:
            return await engine.fetch_scheme_detail(
                scheme_code,
                include_history=True,
                force_refresh=True,
                allow_fallback=False,
            )

    try:
        items = await asyncio.gather(*(fetch_one(code) for code in scheme_codes))
    except LookupError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    curated_codes = {int(fund["scheme_code"]) for fund in CURATED_FUNDS}
    curated_funds = [
        {key: value for key, value in item.items() if key != "nav_history"}
        for item in items
        if int(item["scheme_code"]) in curated_codes
    ]
    cache.set_json("mf:curated_list", curated_funds, ttl_seconds=MF_NAV_CACHE_TTL_SECONDS)
    return {
        "items": items,
        "curated_funds": curated_funds,
        "categories": sorted({str(item["category"]) for item in curated_funds}),
        "as_of_ist": datetime.now(ZoneInfo("Asia/Kolkata")).isoformat(timespec="minutes"),
    }


@router.get("/{scheme_code}", summary="Get live NAV history, trailing returns, and SIP stats for an AMFI scheme")
async def get_mutual_fund_detail(
    scheme_code: int,
    force_refresh: bool = Query(default=False),
) -> dict[str, Any]:
    """Return full NAV history, 1M/3M/6M/1Y/3Y/5Y returns, volatility, drawdown, and 3Y SIP simulation."""
    try:
        return await MutualFundsEngine().fetch_scheme_detail(
            scheme_code,
            include_history=True,
            force_refresh=force_refresh,
            allow_fallback=False,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
