"""Market Scanner endpoints with multi-factor filters and strategic presets."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Query

from app.api.deps import get_current_user, get_repo
from app.db.repository import MarketRepository
from app.services.scanner_engine import build_scanner_advisory, scan_stocks

router = APIRouter(prefix="/scanner", tags=["Market Scanner"], dependencies=[Depends(get_current_user)])


@router.get("", summary="Scan Indian stocks using fundamental filters or presets")
def run_market_scanner(
    preset: str | None = Query(
        default=None,
        description="Preset strategy: growth | value | momentum | dividend",
    ),
    min_pe: float | None = Query(default=None),
    max_pe: float | None = Query(default=None),
    min_roe: float | None = Query(default=None),
    max_debt_equity: float | None = Query(default=None),
    min_revenue_growth: float | None = Query(default=None),
    min_market_cap_cr: float | None = Query(default=None),
    max_market_cap_cr: float | None = Query(default=None),
    market_cap_category: str | None = Query(default=None, description="Large Cap | Mid Cap | Small Cap"),
    sector: str | None = Query(default=None),
    max_cmp: float | None = Query(default=None),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Filter and rank NSE/BSE/MCX instruments and generate Buy/Sell-Fast circuit advisory."""
    stocks = repo.list_stocks(limit=200)
    matched = scan_stocks(
        stocks,
        preset=preset,
        min_pe=min_pe,
        max_pe=max_pe,
        min_roe=min_roe,
        max_debt_equity=max_debt_equity,
        min_revenue_growth=min_revenue_growth,
        min_market_cap_cr=min_market_cap_cr,
        max_market_cap_cr=max_market_cap_cr,
        market_cap_category=market_cap_category,
        sector=sector,
        max_cmp=max_cmp,
    )
    return {
        "count": len(matched),
        "preset": preset,
        "sectors": repo.list_sectors(),
        "advisory": build_scanner_advisory(stocks),
        "items": matched,
    }
