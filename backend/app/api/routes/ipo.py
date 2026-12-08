"""IPO Tracker endpoints covering Upcoming, Open, and Closed Indian IPOs."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query

from app.api.deps import get_current_user, get_repo
from app.core.cache import get_cache
from app.db.repository import MarketRepository
from app.schemas.market import (
    IPOAlertSendRequest,
    IPOAlertSendResponse,
    IPOAlertSettingsResponse,
    IPOAlertSettingsUpdate,
)
from app.services.ipo_alert_service import send_user_ipo_gmp_alert
from app.services.ipo_engine import LiveIPOSyncEngine, evaluate_ipo
from app.services.news_engine import ist_today_bounds

router = APIRouter(prefix="/ipo", tags=["IPO Tracker"], dependencies=[Depends(get_current_user)])


def _build_ipo_response(repo: MarketRepository, status: str | None = None) -> dict[str, Any]:
    all_raw = repo.list_ipos()
    filtered_raw = (
        all_raw
        if not status or status.lower() == "all"
        else [item for item in all_raw if str(item.get("status", "")).lower() == status.strip().lower()]
    )
    evaluated = [evaluate_ipo(item) for item in filtered_raw]
    all_eval = [evaluate_ipo(item) for item in all_raw]
    counts = {
        "upcoming": sum(1 for i in all_eval if i["status"] == "upcoming"),
        "open": sum(1 for i in all_eval if i["status"] == "open"),
        "closed": sum(1 for i in all_eval if i["status"] == "closed"),
    }
    gmp_changes = [
        {
            "symbol": i["symbol"],
            "company": i["company"],
            "status": i["status"],
            "prev_gmp": i["prev_gmp"],
            "gmp": i["gmp"],
            "gmp_change": i["gmp_change"],
            "gmp_pct": i["gmp_pct"],
            "gmp_updated_at": i["gmp_updated_at"],
        }
        for i in all_eval
        if abs(float(i.get("gmp_change", 0.0))) >= 0.01
    ]
    today_str = ist_today_bounds()[0]
    meta = get_cache().get_json(f"ipo:daily_refreshed:{today_str}") or {}
    return {
        "date": today_str,
        "synced_at": meta.get("synced_at", ""),
        "source": meta.get("source", "NSE India + IPOWatch GMP"),
        "count": len(evaluated),
        "counts": counts,
        "gmp_changes": gmp_changes,
        "items": evaluated,
    }


@router.get("", summary="List Upcoming, Open, and Closed IPOs with GMP & AI Risk Rating")
async def list_ipos(
    status: str | None = Query(default=None, description="Filter by status: upcoming | open | closed"),
    refresh: bool = Query(default=False, description="Force live NSE + GMP IPO refresh"),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Return latest Indian IPOs enriched with live GMP %, subscription metrics, and Risk Rating."""
    await LiveIPOSyncEngine(repo).ensure_todays_ipos(force=refresh)
    return _build_ipo_response(repo, status=status)


@router.post("/sync", summary="Sync latest Indian IPOs immediately from NSE & IPOWatch GMP")
async def sync_ipos(
    status: str | None = Query(default=None, description="Optional filter: upcoming | open | closed"),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Force refresh of Open, Upcoming, and Closed Indian IPOs from live exchange feeds."""
    synced = await LiveIPOSyncEngine(repo).sync_live_ipos()
    payload = _build_ipo_response(repo, status=status)
    payload["synced"] = len(synced)
    return payload


def _ipo_counts_for_alerts(repo: MarketRepository) -> tuple[int, int]:
    all_eval = [evaluate_ipo(item) for item in repo.list_ipos()]
    upcoming_cnt = sum(1 for i in all_eval if i["status"] == "upcoming")
    gmp_cnt = sum(1 for i in all_eval if abs(float(i.get("gmp_change", 0.0))) >= 0.01)
    return upcoming_cnt, gmp_cnt


@router.get("/alerts", response_model=IPOAlertSettingsResponse, summary="Get Upcoming IPO & GMP alert settings")
def get_ipo_alerts(
    user: dict[str, Any] = Depends(get_current_user),
    repo: MarketRepository = Depends(get_repo),
) -> IPOAlertSettingsResponse:
    """Return user's Upcoming IPO & GMP change alert subscription preferences."""
    settings_row = repo.get_user_ipo_alert_settings(int(user["id"])) or user
    default_email = str(settings_row.get("ipo_alert_email") or settings_row.get("alert_email") or "")
    if not default_email and "@" in str(user.get("email") or ""):
        default_email = str(user["email"])
    upcoming_cnt, gmp_cnt = _ipo_counts_for_alerts(repo)
    return IPOAlertSettingsResponse(
        ipo_alerts_enabled=bool(settings_row.get("ipo_alerts_enabled", False)),
        ipo_alert_email=default_email,
        last_ipo_alert_at=str(settings_row.get("last_ipo_alert_at") or ""),
        upcoming_count=upcoming_cnt,
        gmp_changes_count=gmp_cnt,
    )


@router.patch("/alerts", response_model=IPOAlertSettingsResponse, summary="Update Upcoming IPO & GMP alert settings")
def update_ipo_alerts(
    payload: IPOAlertSettingsUpdate,
    user: dict[str, Any] = Depends(get_current_user),
    repo: MarketRepository = Depends(get_repo),
) -> IPOAlertSettingsResponse:
    """Enable or update email destination for Upcoming IPO & GMP change alerts."""
    clean_email = payload.ipo_alert_email.strip().lower()
    if payload.ipo_alerts_enabled and ("@" not in clean_email or "." not in clean_email.split("@")[-1]):
        raise HTTPException(
            status_code=422,
            detail="Please enter a valid email address for Upcoming IPO & GMP alerts.",
        )

    updated = repo.update_user_ipo_alert_settings(
        int(user["id"]),
        ipo_alerts_enabled=payload.ipo_alerts_enabled,
        ipo_alert_email=clean_email,
    )
    assert updated is not None
    upcoming_cnt, gmp_cnt = _ipo_counts_for_alerts(repo)
    return IPOAlertSettingsResponse(
        ipo_alerts_enabled=bool(updated.get("ipo_alerts_enabled", False)),
        ipo_alert_email=str(updated.get("ipo_alert_email") or ""),
        last_ipo_alert_at=str(updated.get("last_ipo_alert_at") or ""),
        upcoming_count=upcoming_cnt,
        gmp_changes_count=gmp_cnt,
    )


@router.post("/alerts/send-now", response_model=IPOAlertSendResponse, summary="Send Upcoming IPO & GMP alert immediately")
def send_ipo_alert_now(
    payload: IPOAlertSendRequest | None = None,
    user: dict[str, Any] = Depends(get_current_user),
    repo: MarketRepository = Depends(get_repo),
) -> IPOAlertSendResponse:
    """Deliver an instant summary of Upcoming IPOs, Open IPOs, and recent GMP changes via email."""
    settings_row = repo.get_user_ipo_alert_settings(int(user["id"])) or user
    merged_user = {**user, **settings_row}
    recipient = (
        (payload.recipient_email if payload else None)
        or str(merged_user.get("ipo_alert_email") or "")
        or str(merged_user.get("alert_email") or "")
    )
    if not recipient and "@" in str(user.get("email") or ""):
        recipient = str(user["email"])
    if not recipient or "@" not in recipient or "." not in recipient.split("@")[-1]:
        raise HTTPException(status_code=422, detail="Please enter a valid recipient email address.")

    try:
        result = send_user_ipo_gmp_alert(repo, merged_user, recipient_email=recipient)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Unable to deliver IPO alert: {exc}") from exc

    return IPOAlertSendResponse(**result)
