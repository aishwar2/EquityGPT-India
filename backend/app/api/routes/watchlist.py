"""Watchlist endpoints for NSE, BSE, and MCX tracking and End-of-Day performance alerts."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query

from app.api.deps import get_current_user, get_repo
from app.core.security import parse_symbol_and_exchange, sanitize_text
from app.db.repository import MarketRepository
from app.schemas.market import (
    WatchlistAddRequest,
    WatchlistAlertSettingsResponse,
    WatchlistAlertSettingsUpdate,
    WatchlistSendAlertRequest,
    WatchlistSendAlertResponse,
)
from app.services.alert_service import enrich_watchlist_items, send_user_eod_watchlist_alert
from app.services.live_market_sync import LiveMarketSyncService

router = APIRouter(prefix="/watchlist", tags=["Watchlist"])


@router.get("", summary="Get user's saved watchlist across NSE, BSE, and MCX")
def get_watchlist(
    exchange: str = Query(default="ALL", description="Filter by ALL | NSE | BSE | MCX"),
    user: dict[str, Any] = Depends(get_current_user),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """List saved instruments with exchange tags, live price changes, 52W range, and AI rating."""
    exch = (exchange or "ALL").strip().upper()
    items = repo.list_watchlist(int(user["id"]), exchange=exch)
    return {"count": len(items), "exchange": exch, "items": enrich_watchlist_items(items, repo)}


@router.post("", summary="Add or update any NSE, BSE, or MCX stock/commodity in watchlist")
async def add_watchlist_item(
    payload: WatchlistAddRequest,
    user: dict[str, Any] = Depends(get_current_user),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Save any NSE, BSE, or MCX ticker/commodity to the watchlist, resolving live if unseeded."""
    try:
        symbol, target_exchange = parse_symbol_and_exchange(payload.ticker, payload.exchange)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    stock = repo.get_stock_by_ticker(symbol)
    if not stock or (target_exchange != "AUTO" and str(stock.get("exchange", "NSE")).upper() != target_exchange):
        service = LiveMarketSyncService(repo)
        try:
            resolved_stock, _, _ = await service.resolve_and_sync_instrument(symbol, exchange=target_exchange)
            symbol = str(resolved_stock["ticker"]).upper()
            stock = repo.get_stock_by_ticker(symbol) or resolved_stock
        except LookupError as exc:
            if not stock:
                raise HTTPException(status_code=404, detail=str(exc)) from exc
        except Exception as exc:
            if not stock:
                raise HTTPException(
                    status_code=404,
                    detail=f"Stock or commodity '{symbol}' not found on NSE, BSE, or MCX.",
                ) from exc

    clean_notes = sanitize_text(payload.notes, max_length=255)
    items = repo.add_to_watchlist(int(user["id"]), symbol, payload.target_price, clean_notes)
    return {"count": len(items), "items": enrich_watchlist_items(items, repo)}


@router.post("/sync", summary="Refresh live prices for all watchlist instruments")
async def sync_watchlist_prices(
    user: dict[str, Any] = Depends(get_current_user),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Fetch latest live NSE, BSE, and MCX prices for every symbol in the user's watchlist."""
    items = repo.list_watchlist(int(user["id"]))
    service = LiveMarketSyncService(repo)
    synced = 0
    if items:
        async with service._new_client() as client:
            for item in items:
                try:
                    if await service.sync_stock(item["ticker"], client) is not None:
                        synced += 1
                except Exception:
                    continue
    refreshed = repo.list_watchlist(int(user["id"]))
    return {"synced": synced, "count": len(refreshed), "items": enrich_watchlist_items(refreshed, repo)}


@router.get("/alerts", response_model=WatchlistAlertSettingsResponse, summary="Get EOD watchlist alert settings")
def get_watchlist_alerts(
    user: dict[str, Any] = Depends(get_current_user),
    repo: MarketRepository = Depends(get_repo),
) -> WatchlistAlertSettingsResponse:
    """Return user's End-of-Day watchlist performance email alert preferences."""
    settings_row = repo.get_user_alert_settings(int(user["id"])) or user
    default_email = str(settings_row.get("alert_email") or "")
    if not default_email and "@" in str(user.get("email") or ""):
        default_email = str(user["email"])
    return WatchlistAlertSettingsResponse(
        eod_alerts_enabled=bool(settings_row.get("eod_alerts_enabled", False)),
        alert_email=default_email,
        alert_send_time_ist=str(settings_row.get("alert_send_time_ist") or "15:45"),
        last_eod_alert_date=str(settings_row.get("last_eod_alert_date") or ""),
    )


@router.patch("/alerts", response_model=WatchlistAlertSettingsResponse, summary="Update EOD watchlist alert settings")
def update_watchlist_alerts(
    payload: WatchlistAlertSettingsUpdate,
    user: dict[str, Any] = Depends(get_current_user),
    repo: MarketRepository = Depends(get_repo),
) -> WatchlistAlertSettingsResponse:
    """Configure daily End-of-Day watchlist performance email alerts."""
    hh, mm = payload.alert_send_time_ist.split(":")
    if not (0 <= int(hh) <= 23 and 0 <= int(mm) <= 59):
        raise HTTPException(status_code=422, detail="Alert send time must be a valid HH:MM 24-hour time in IST.")

    clean_email = payload.alert_email.strip().lower()
    if payload.eod_alerts_enabled and ("@" not in clean_email or "." not in clean_email.split("@")[-1]):
        raise HTTPException(status_code=422, detail="Please enter a valid email address for EOD alerts.")

    updated = repo.update_user_alert_settings(
        int(user["id"]),
        eod_alerts_enabled=payload.eod_alerts_enabled,
        alert_email=clean_email,
        alert_send_time_ist=payload.alert_send_time_ist,
    )
    assert updated is not None
    return WatchlistAlertSettingsResponse(
        eod_alerts_enabled=bool(updated.get("eod_alerts_enabled", False)),
        alert_email=str(updated.get("alert_email") or ""),
        alert_send_time_ist=str(updated.get("alert_send_time_ist") or "15:45"),
        last_eod_alert_date=str(updated.get("last_eod_alert_date") or ""),
    )


@router.post("/alerts/send-now", response_model=WatchlistSendAlertResponse, summary="Send EOD watchlist alert immediately")
async def send_watchlist_alert_now(
    payload: WatchlistSendAlertRequest | None = None,
    user: dict[str, Any] = Depends(get_current_user),
    repo: MarketRepository = Depends(get_repo),
) -> WatchlistSendAlertResponse:
    """Trigger an End-of-Day watchlist performance alert immediately."""
    settings_row = repo.get_user_alert_settings(int(user["id"])) or user
    merged_user = {**user, **settings_row}
    recipient = (payload.recipient_email if payload else None) or str(merged_user.get("alert_email") or "")
    if not recipient and "@" in str(user.get("email") or ""):
        recipient = str(user["email"])
    if not recipient or "@" not in recipient or "." not in recipient.split("@")[-1]:
        raise HTTPException(status_code=422, detail="Please enter a valid recipient email address for the alert.")

    try:
        result = await send_user_eod_watchlist_alert(
            repo,
            merged_user,
            recipient_email=recipient,
            sync_live=True,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Unable to deliver EOD alert: {exc}") from exc

    return WatchlistSendAlertResponse(**result)


@router.delete("/{ticker}", summary="Remove a stock from watchlist")
def remove_watchlist_item(
    ticker: str,
    user: dict[str, Any] = Depends(get_current_user),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Remove a stock or commodity ticker from the user's watchlist."""
    try:
        symbol, _ = parse_symbol_and_exchange(ticker)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    items = repo.remove_from_watchlist(int(user["id"]), symbol)
    return {"count": len(items), "items": enrich_watchlist_items(items, repo)}
