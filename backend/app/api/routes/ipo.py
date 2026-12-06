"""IPO Tracker endpoints covering Upcoming, Open, and Closed Indian IPOs."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Query

from app.api.deps import get_repo
from app.db.repository import MarketRepository
from app.services.ipo_engine import evaluate_ipo

router = APIRouter(prefix="/ipo", tags=["IPO Tracker"])


@router.get("", summary="List Upcoming, Open, and Closed IPOs with GMP & AI Risk Rating")
def list_ipos(
    status: str | None = Query(default=None, description="Filter by status: upcoming | open | closed"),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Return Indian mainboard IPOs enriched with GMP %, subscription metrics, and Risk Rating."""
    raw_ipos = repo.list_ipos(status=status)
    evaluated = [evaluate_ipo(item) for item in raw_ipos]
    counts = {
        "upcoming": sum(1 for i in evaluated if i["status"] == "upcoming"),
        "open": sum(1 for i in evaluated if i["status"] == "open"),
        "closed": sum(1 for i in evaluated if i["status"] == "closed"),
    }
    return {
        "count": len(evaluated),
        "counts": counts,
        "items": evaluated,
    }
