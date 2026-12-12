"""Live market data synchronization endpoints for NSE quotes, indices, and news."""

from __future__ import annotations

from datetime import UTC, datetime, time, timedelta
from typing import Any

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query

from app.api.deps import get_current_user, get_repo
from app.core.cache import get_cache
from app.core.config import get_settings
from app.core.security import normalize_ticker
from app.db.repository import MarketRepository
from app.services.live_market_sync import LiveMarketSyncService
from app.services.news_engine import IST_TZ

router = APIRouter(prefix="/market", tags=["Live Market Sync"], dependencies=[Depends(get_current_user)])

# Major NSE / BSE / MCX fixed holidays (YYYY-MM-DD) for accurate next-open countdowns
INDIAN_MARKET_HOLIDAYS: set[str] = {
    "2026-01-26",  # Republic Day
    "2026-03-03",  # Holi
    "2026-03-26",  # Ram Navami
    "2026-03-31",  # Mahavir Jayanti
    "2026-04-03",  # Good Friday
    "2026-04-14",  # Dr. B.R. Ambedkar Jayanti
    "2026-05-01",  # Maharashtra Day
    "2026-08-15",  # Independence Day
    "2026-10-02",  # Mahatma Gandhi Jayanti
    "2026-10-20",  # Dussehra
    "2026-11-10",  # Diwali Balipratipada
    "2026-11-24",  # Guru Nanak Jayanti
    "2026-12-25",  # Christmas
}


def _is_us_dst(dt_ist: datetime) -> bool:
    """MCX evening close shifts from 23:30 IST to 23:55 IST during US DST (2nd Sun Mar - 1st Sun Nov)."""
    year = dt_ist.year
    # 2nd Sunday of March
    mar1 = datetime(year, 3, 1, tzinfo=IST_TZ)
    mar_sun2 = mar1 + timedelta(days=(6 - mar1.weekday()) % 7 + 7)
    # 1st Sunday of November
    nov1 = datetime(year, 11, 1, tzinfo=IST_TZ)
    nov_sun1 = nov1 + timedelta(days=(6 - nov1.weekday()) % 7)
    return mar_sun2.date() <= dt_ist.date() < nov_sun1.date()


def _next_trading_day_open(now_ist: datetime, open_t: time) -> datetime:
    candidate = now_ist.date() + timedelta(days=1)
    while candidate.weekday() >= 5 or candidate.isoformat() in INDIAN_MARKET_HOLIDAYS:
        candidate += timedelta(days=1)
    return datetime.combine(candidate, open_t, tzinfo=IST_TZ)


def compute_market_sessions(now_utc: datetime | None = None) -> list[dict[str, Any]]:
    """Compute live IST opening/closing status and countdowns for NSE, BSE, and MCX."""
    now_ist = (now_utc or datetime.now(UTC)).astimezone(IST_TZ)
    is_trading_day = now_ist.weekday() < 5 and now_ist.date().isoformat() not in INDIAN_MARKET_HOLIDAYS
    mcx_close_time = time(23, 55) if _is_us_dst(now_ist) else time(23, 30)

    specs = [
        {
            "market": "NSE",
            "full_name": "National Stock Exchange",
            "segment": "Equities · F&O · Currency",
            "pre_open": time(9, 0),
            "open_time": time(9, 15),
            "close_time": time(15, 30),
        },
        {
            "market": "BSE",
            "full_name": "Bombay Stock Exchange",
            "segment": "Equities · Sensex · SME",
            "pre_open": time(9, 0),
            "open_time": time(9, 15),
            "close_time": time(15, 30),
        },
        {
            "market": "MCX",
            "full_name": "Multi Commodity Exchange",
            "segment": "Gold · Silver · Crude · Metals",
            "pre_open": None,
            "open_time": time(9, 0),
            "close_time": mcx_close_time,
        },
    ]

    sessions: list[dict[str, Any]] = []
    for spec in specs:
        open_t: time = spec["open_time"]
        close_t: time = spec["close_time"]
        pre_open_t: time | None = spec["pre_open"]
        today_open = datetime.combine(now_ist.date(), open_t, tzinfo=IST_TZ)
        today_close = datetime.combine(now_ist.date(), close_t, tzinfo=IST_TZ)

        if is_trading_day and today_open <= now_ist < today_close:
            status = "OPEN"
            countdown_label = "Closes in"
            target_dt = today_close
            total_sec = (today_close - today_open).total_seconds()
            elapsed_sec = (now_ist - today_open).total_seconds()
            progress_pct = round(min(100.0, max(0.0, (elapsed_sec / total_sec) * 100.0)), 1)
        elif is_trading_day and pre_open_t is not None and datetime.combine(now_ist.date(), pre_open_t, tzinfo=IST_TZ) <= now_ist < today_open:
            status = "PRE-OPEN"
            countdown_label = "Opens in"
            target_dt = today_open
            progress_pct = 0.0
        elif is_trading_day and now_ist < today_open:
            status = "CLOSED"
            countdown_label = "Opens in"
            target_dt = today_open
            progress_pct = 0.0
        else:
            status = "CLOSED"
            countdown_label = "Opens in"
            target_dt = _next_trading_day_open(now_ist, open_t)
            progress_pct = 0.0

        remaining_seconds = max(0, int((target_dt - now_ist).total_seconds()))
        sessions.append(
            {
                "market": spec["market"],
                "full_name": spec["full_name"],
                "segment": spec["segment"],
                "status": status,
                "countdown_label": countdown_label,
                "remaining_seconds": remaining_seconds,
                "open_time_ist": open_t.strftime("%H:%M IST"),
                "close_time_ist": close_t.strftime("%H:%M IST"),
                "next_event_at_ist": target_dt.strftime("%a %d %b, %H:%M IST"),
                "session_progress_pct": progress_pct,
            }
        )
    return sessions


@router.get("/sessions", summary="Get opening & closing countdowns for NSE, BSE, and MCX")
def get_market_sessions() -> dict[str, Any]:
    """Return live IST market status and opening/closing countdowns for NSE, BSE, and MCX."""
    now_ist = datetime.now(UTC).astimezone(IST_TZ)
    return {
        "server_time_ist": now_ist.isoformat(),
        "display_time_ist": now_ist.strftime("%d %b %Y, %H:%M:%S IST"),
        "markets": compute_market_sessions(now_ist.astimezone(UTC)),
    }


@router.get("/sync-status", summary="Get live market synchronization status")
def get_sync_status() -> dict[str, Any]:
    """Return latest live market sync status and scheduler configuration."""
    settings = get_settings()
    cached = get_cache().get_json("live:sync_status")
    return {
        "auto_sync_enabled": settings.enable_live_market_sync,
        "live_rss_enabled": settings.enable_live_rss,
        "sync_interval_seconds": settings.live_sync_interval_seconds,
        "last_sync": cached,
    }


@router.post("/sync", summary="Trigger live NSE quote, index, and RSS news sync")
async def trigger_market_sync(
    include_news: bool = Query(default=True, description="Also fetch ET & Moneycontrol RSS news"),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Synchronize live NSE quotes, Indian indices, AI scores, and news from upstream feeds."""
    service = LiveMarketSyncService(repo)
    return await service.sync_all(include_news=include_news)


@router.post("/sync/{ticker}", summary="Sync live quote and technicals for a single stock")
async def trigger_single_stock_sync(
    ticker: str,
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Fetch live NSE price, 52W High/Low, 50/200-DMA, and RSI-14 for one ticker."""
    try:
        symbol = normalize_ticker(ticker)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    service = LiveMarketSyncService(repo)
    async with httpx.AsyncClient(
        timeout=6.0,
        headers={"User-Agent": "Mozilla/5.0 (compatible; MarketMitraAI/1.0)"},
    ) as client:
        try:
            updated = await service.sync_stock(symbol, client)
        except Exception as exc:
            raise HTTPException(status_code=502, detail=f"Upstream sync failed for {symbol}: {exc}") from exc

    if not updated:
        raise HTTPException(status_code=404, detail=f"Stock '{symbol}' not found.")

    get_cache().clear_prefix("stocks:")
    get_cache().clear_prefix("dashboard:overview:")
    return {"status": "synced", "stock": updated}
