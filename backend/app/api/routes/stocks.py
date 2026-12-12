"""Stock universe, search, sector metadata, and Market Pulse dashboard endpoints."""

from __future__ import annotations

import asyncio
import os
from collections import defaultdict
from contextlib import suppress
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query

from app.api.deps import get_current_user, get_repo
from app.core.cache import get_cache
from app.core.security import normalize_ticker
from app.db.repository import MarketRepository
from app.services.ipo_engine import LiveIPOSyncEngine, are_stored_ipos_relevant, evaluate_ipo
from app.services.live_market_sync import LiveMarketSyncService, to_yahoo_nse_symbol
from app.services.market_performance import calculate_ten_session_performance, top_market_movers
from app.services.news_engine import NewsEngine, ist_today_bounds
from app.services.scoring_engine import score_stock

router = APIRouter(tags=["Stocks & Market Pulse"], dependencies=[Depends(get_current_user)])
_indices_sync_task: asyncio.Task[list[dict[str, Any]]] | None = None


async def _run_indices_refresh(repo: MarketRepository) -> list[dict[str, Any]]:
    """Safely refresh live indices in background without raising on network errors."""
    with suppress(Exception):
        return await LiveMarketSyncService(repo).refresh_indices()
    return []


@router.get("/stocks", summary="List and search NSE/BSE stocks")
def list_stocks(
    q: str | None = Query(default=None, description="Search by ticker, company name, sector, or theme"),
    sector: str | None = Query(default=None, description="Filter by sector"),
    limit: int = Query(default=50, ge=1, le=200),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Return stocks enriched with AI recommendation scores and ratings."""
    cache_key = f"stocks:{q or ''}:{sector or ''}:{limit}"
    cache = get_cache()
    cached = cache.get_json(cache_key)
    if cached is not None:
        return cached

    stocks = repo.list_stocks(search=q, sector=sector, limit=limit)
    enriched = []
    for s in stocks:
        sc = score_stock(s)
        enriched.append(
            {
                **s,
                "ai_score": sc.final_score,
                "ai_rating": sc.rating,
                "ai_signal": sc.signal,
            }
        )
    result = {
        "count": len(enriched),
        "sectors": repo.list_sectors(),
        "items": enriched,
    }
    cache.set_json(cache_key, result, ttl_seconds=60)
    return result


@router.get("/stocks/search", summary="Search stocks and commodities across NSE, BSE, and MCX")
async def search_stocks_universe(
    q: str = Query(..., min_length=1, max_length=80, description="Ticker, company name, or MCX commodity"),
    exchange: str = Query(default="ALL", description="ALL | NSE | BSE | MCX"),
    limit: int = Query(default=15, ge=1, le=30),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Search local tracked stocks plus live NSE (.NS), BSE (.BO), and MCX instruments."""
    service = LiveMarketSyncService(repo)
    items = await service.search_universe(q, exchange=exchange, limit=limit)
    return {"count": len(items), "query": q, "exchange": exchange.upper(), "items": items}


@router.get("/stocks/{ticker}", summary="Get single stock quote & metrics")
def get_stock(ticker: str, repo: MarketRepository = Depends(get_repo)) -> dict[str, Any]:
    """Fetch fundamental, technical, and shareholding metrics for a single NSE/BSE ticker."""
    try:
        symbol = normalize_ticker(ticker)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    stock = repo.get_stock_by_ticker(symbol)
    if not stock:
        raise HTTPException(status_code=404, detail=f"Stock '{symbol}' not found.")

    sc = score_stock(stock)
    return {
        **stock,
        "ai_score": sc.final_score,
        "ai_rating": sc.rating,
        "ai_signal": sc.signal,
    }


def _classify_market_nature(change_pct: float, breadth_ratio: float | None = None) -> str:
    """Classify market session sentiment as Bullish, Bearish, or Neutral."""
    score = 0.0
    if change_pct >= 0.35:
        score += 1.0
    elif change_pct <= -0.35:
        score -= 1.0

    if breadth_ratio is not None:
        if breadth_ratio >= 0.6:
            score += 0.5
        elif breadth_ratio <= 0.4:
            score -= 0.5

    if score >= 0.5:
        return "Bullish"
    if score <= -0.5:
        return "Bearish"
    return "Neutral"


def _build_market_command_center(
    indices: list[dict[str, Any]],
    stocks: list[dict[str, Any]],
    news: list[dict[str, Any]],
) -> dict[str, Any]:
    """Compute Current Market Status, Yesterday Session Nature, and Tomorrow Outlook."""
    by_name = {str(idx.get("name", "")).upper(): idx for idx in indices}
    nifty = by_name.get("NIFTY 50", indices[0] if indices else {})
    sensex = by_name.get("SENSEX", {})
    vix = by_name.get("INDIA VIX", {})

    total_tracked = max(len(stocks), 1)
    advances = sum(1 for s in stocks if float(s.get("day_change_pct", 0.0)) >= 0)
    declines = len(stocks) - advances
    breadth_ratio = advances / total_tracked

    nifty_val = float(nifty.get("value", 0.0))
    nifty_pts = float(nifty.get("change", 0.0))
    nifty_pct = float(nifty.get("change_pct", 0.0))
    sensex_val = float(sensex.get("value", 0.0))
    sensex_pts = float(sensex.get("change", 0.0))
    sensex_pct = float(sensex.get("change_pct", 0.0))
    vix_val = float(vix.get("value", 14.0))
    vix_chg = float(vix.get("change", 0.0))

    current_nature = _classify_market_nature(nifty_pct, breadth_ratio)
    current_summary = (
        f"NIFTY 50 {nifty_pts:+.2f} pts ({nifty_pct:+.2f}%) · "
        f"{advances}/{len(stocks)} stocks advancing · India VIX {vix_val:.2f}."
    )

    yest_nifty_pts = nifty.get("yesterday_change")
    yest_nifty_pct = nifty.get("yesterday_change_pct")
    yest_sensex_pts = sensex.get("yesterday_change")
    yest_sensex_pct = sensex.get("yesterday_change_pct")
    nifty_prev_close = round(float(nifty.get("prev_close") or (nifty_val - nifty_pts)), 2)
    sensex_prev_close = round(float(sensex.get("prev_close") or (sensex_val - sensex_pts)), 2)

    if yest_nifty_pts is not None and yest_nifty_pct is not None:
        yest_nature = _classify_market_nature(float(yest_nifty_pct))
        yest_summary = (
            f"Previous close at {nifty_prev_close:,.2f} "
            f"({float(yest_nifty_pts):+.2f} pts / {float(yest_nifty_pct):+.2f}%)."
        )
    else:
        yest_nature = "Neutral"
        yest_summary = (
            f"Previous session closed at NIFTY {nifty_prev_close:,.2f} · SENSEX {sensex_prev_close:,.2f}. "
            "Live index points delta syncs automatically."
        )

    # Quantitative Tomorrow Outlook based on DMA trend, RSI, VIX, breadth & news sentiment
    outlook_score = 0
    drivers: list[str] = []

    if breadth_ratio >= 0.6:
        outlook_score += 1
        drivers.append(f"Positive market breadth ({advances} advances vs {declines} declines)")
    elif breadth_ratio <= 0.4:
        outlook_score -= 1
        drivers.append(f"Weak market breadth ({declines} declines vs {advances} advances)")
    else:
        drivers.append(f"Balanced breadth ({advances} advances vs {declines} declines)")

    dma_50 = nifty.get("dma_50")
    dma_200 = nifty.get("dma_200")
    rsi_14 = nifty.get("rsi_14")
    if dma_50 and dma_200 and nifty_val > 0:
        if nifty_val > float(dma_50) and float(dma_50) >= float(dma_200):
            outlook_score += 1
            drivers.append(f"NIFTY above 50-DMA ({float(dma_50):,.0f}) & 200-DMA ({float(dma_200):,.0f})")
        elif nifty_val < float(dma_50):
            outlook_score -= 1
            drivers.append(f"NIFTY trading below 50-DMA ({float(dma_50):,.0f})")

    if rsi_14 is not None:
        rsi_val = float(rsi_14)
        if 52.0 <= rsi_val <= 68.0:
            outlook_score += 1
            drivers.append(f"Healthy NIFTY RSI-14 momentum at {rsi_val:.1f}")
        elif rsi_val >= 75.0:
            outlook_score -= 1
            drivers.append(f"Overbought NIFTY RSI-14 ({rsi_val:.1f}) signals pullback risk")
        elif rsi_val <= 35.0:
            drivers.append(f"Oversold NIFTY RSI-14 ({rsi_val:.1f}) near support")

    bull_news = sum(1 for n in news if str(n.get("sentiment", "")).lower() == "bullish")
    bear_news = sum(1 for n in news if str(n.get("sentiment", "")).lower() == "bearish")
    if bull_news > bear_news:
        outlook_score += 1
        drivers.append(f"News flow skews Bullish ({bull_news} bullish vs {bear_news} bearish)")
    elif bear_news > bull_news:
        outlook_score -= 1
        drivers.append(f"News flow skews Bearish ({bear_news} bearish vs {bull_news} bullish)")

    if vix_val >= 18.0 or vix_chg >= 0.8:
        outlook_score -= 1
    elif vix_val <= 15.0 and vix_chg <= 0:
        outlook_score += 1

    implied_move_pct = round(max(0.35, min(2.5, vix_val / 15.87)), 2)
    implied_pts = round(nifty_val * (implied_move_pct / 100.0), 0) if nifty_val > 0 else 0.0
    drivers.append(f"India VIX {vix_val:.2f} implies ±{implied_move_pct:.2f}% (~±{implied_pts:.0f} NIFTY pts) range")

    if outlook_score >= 2:
        tomorrow_bias = "Bullish"
        confidence = "High" if outlook_score >= 3 else "Medium"
    elif outlook_score <= -2:
        tomorrow_bias = "Bearish"
        confidence = "High" if outlook_score <= -3 else "Medium"
    else:
        tomorrow_bias = "Neutral"
        confidence = "Medium" if abs(outlook_score) == 1 else "Low"

    return {
        "current": {
            "nature": current_nature,
            "nifty_value": nifty_val,
            "nifty_points": nifty_pts,
            "nifty_pct": nifty_pct,
            "sensex_value": sensex_val,
            "sensex_points": sensex_pts,
            "sensex_pct": sensex_pct,
            "vix_value": vix_val,
            "vix_change": vix_chg,
            "summary": current_summary,
        },
        "yesterday": {
            "nature": yest_nature,
            "nifty_prev_close": nifty_prev_close,
            "nifty_points": yest_nifty_pts,
            "nifty_pct": yest_nifty_pct,
            "sensex_prev_close": sensex_prev_close,
            "sensex_points": yest_sensex_pts,
            "sensex_pct": yest_sensex_pct,
            "summary": yest_summary,
        },
        "tomorrow_outlook": {
            "bias": tomorrow_bias,
            "confidence": confidence,
            "implied_move_pct": implied_move_pct,
            "implied_nifty_points": implied_pts,
            "expected_nifty_low": round(nifty_val - implied_pts, 0) if nifty_val > 0 else 0.0,
            "expected_nifty_high": round(nifty_val + implied_pts, 0) if nifty_val > 0 else 0.0,
            "drivers": drivers[:4],
            "disclaimer": "Quantitative technical & sentiment projection (educational, not financial advice).",
        },
    }


@router.get("/dashboard", summary="Market Pulse Dashboard Overview")
async def dashboard_overview(repo: MarketRepository = Depends(get_repo)) -> dict[str, Any]:
    """Return Indian market indices, command center outlook, top AI picks, IPOs, and today's news."""
    today_str, today_start_utc = ist_today_bounds()
    cache = get_cache()
    cache_key = f"dashboard:overview:v2:{today_str}"
    cached = cache.get_json(cache_key)
    if cached is not None:
        return cached

    existing_news = repo.list_news(limit=4, published_after=today_start_utc) or repo.list_news(limit=4)
    if not existing_news:
        await NewsEngine(repo).ensure_todays_news()
    else:
        # Refresh today's RSS in background so dashboard responds instantaneously
        asyncio.create_task(NewsEngine(repo).ensure_todays_news())

    stocks = repo.list_stocks(limit=1000)
    scored = []
    sector_changes: dict[str, list[float]] = defaultdict(list)

    for s in stocks:
        sc = score_stock(s)
        scored.append({**s, "ai_score": sc.final_score, "ai_rating": sc.rating, "ai_signal": sc.signal})
        sector_changes[s["sector"]].append(float(s["day_change_pct"]))

    top_picks = sorted(scored, key=lambda x: x["ai_score"], reverse=True)[:5]
    top_gainers = sorted(scored, key=lambda x: x["day_change_pct"], reverse=True)[:10]
    top_losers = sorted(scored, key=lambda x: x["day_change_pct"])[:10]
    top_20_movers = top_market_movers(scored)
    sector_heatmap = [
        {
            "sector": sec,
            "avg_change_pct": round(sum(vals) / len(vals), 2),
            "stock_count": len(vals),
        }
        for sec, vals in sorted(sector_changes.items())
    ]

    live_indices = cache.get_json("live:indices")
    if live_indices is None and not os.getenv("PYTEST_CURRENT_TEST"):
        global _indices_sync_task
        if _indices_sync_task is None or _indices_sync_task.done():
            _indices_sync_task = asyncio.create_task(_run_indices_refresh(repo))

    indices = live_indices or [
        {"name": "NIFTY 50", "value": 24677.80, "change": 182.45, "change_pct": 0.74},
        {"name": "SENSEX", "value": 81709.12, "change": 568.90, "change_pct": 0.70},
        {"name": "BANK NIFTY", "value": 53509.50, "change": 412.30, "change_pct": 0.78},
        {"name": "INDIA VIX", "value": 14.18, "change": -0.46, "change_pct": -3.14},
    ]

    raw_ipos = repo.list_ipos()
    if not os.getenv("PYTEST_CURRENT_TEST"):
        ipo_engine = LiveIPOSyncEngine(repo)
        if not are_stored_ipos_relevant(raw_ipos, today_ist=today_str):
            with suppress(Exception):
                await ipo_engine.ensure_todays_ipos()
            raw_ipos = repo.list_ipos()
        elif cache.get_json(f"ipo:daily_refreshed:{today_str}") is None:
            asyncio.create_task(ipo_engine.ensure_todays_ipos())

    all_ipos = [evaluate_ipo(i) for i in raw_ipos]
    open_ipos = [i for i in all_ipos if i["status"] == "open"]
    highlighted_ipos = open_ipos[:4] if open_ipos else [i for i in all_ipos if i["status"] == "upcoming"][:4]
    news = repo.list_news(limit=4, published_after=today_start_utc) or repo.list_news(limit=4)

    payload = {
        "indices": indices,
        "sync_status": cache.get_json("live:sync_status"),
        "market_breadth": {
            "advances": sum(1 for s in stocks if float(s["day_change_pct"]) >= 0),
            "declines": sum(1 for s in stocks if float(s["day_change_pct"]) < 0),
            "total_tracked": len(stocks),
        },
        "market_command_center": _build_market_command_center(indices, stocks, news),
        "ipo_overview": {
            "open_count": sum(1 for i in all_ipos if i["status"] == "open"),
            "upcoming_count": sum(1 for i in all_ipos if i["status"] == "upcoming"),
            "closed_count": sum(1 for i in all_ipos if i["status"] == "closed"),
            "apply_count": sum(1 for i in all_ipos if i["status"] in ("open", "upcoming") and "apply" in str(i.get("should_apply", "")).lower()),
            "high_allotment_count": sum(1 for i in all_ipos if i["status"] in ("open", "upcoming") and i.get("allotment_chance") == "High"),
        },
        "top_ai_picks": top_picks,
        "top_gainers": top_gainers,
        "top_losers": top_losers,
        "top_20_gainers": top_20_movers["gainers"],
        "top_20_losers": top_20_movers["losers"],
        "sector_heatmap": sector_heatmap,
        "open_ipos": highlighted_ipos,
        "latest_news": news,
    }
    cache.set_json(cache_key, payload, ttl_seconds=120)
    return payload


@router.get("/market-performance/10d", summary="Top market performers across the last 10 trading sessions")
async def ten_day_market_performance(
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Rank the tracked NSE/BSE universe using actual daily closes from the last 10 sessions."""
    cache = get_cache()
    cache_key = "market:performance:10sessions"
    cached = cache.get_json(cache_key)
    if cached is not None:
        return cached

    stocks = [
        stock for stock in repo.list_stocks(limit=1000)
        if str(stock.get("exchange") or "NSE").upper() in {"NSE", "BSE"}
    ]
    service = LiveMarketSyncService(repo)
    semaphore = asyncio.Semaphore(12)
    coverage: list[dict[str, Any]] = []
    failed_count = 0

    async with service._new_client() as client:
        async def fetch_performance(stock: dict[str, Any]) -> dict[str, Any] | None:
            nonlocal failed_count
            ticker = str(stock["ticker"]).strip().upper()
            exchange = str(stock.get("exchange") or "NSE").upper()
            yahoo_symbol = (
                f"{ticker}.BO"
                if exchange == "BSE"
                else to_yahoo_nse_symbol(ticker)
            )
            try:
                async with semaphore:
                    chart = await service._fetch_chart(yahoo_symbol, client, period="1mo")
            except Exception:
                failed_count += 1
                return None
            result = calculate_ten_session_performance(stock, chart.get("history", []))
            if result is not None:
                coverage.append(result)
            return result

        await asyncio.gather(*(fetch_performance(stock) for stock in stocks))

    ranked = sorted(coverage, key=lambda item: item["change_pct"])
    result = {
        "period_sessions": 10,
        "universe_count": len(stocks),
        "coverage_count": len(coverage),
        "unavailable_count": max(0, len(stocks) - len(coverage)),
        "failed_count": failed_count,
        "data_status": "available" if ranked else "unavailable",
        "top_gainer": ranked[-1] if ranked else None,
        "top_loser": ranked[0] if ranked else None,
    }
    cache.set_json(cache_key, result, ttl_seconds=1800 if ranked else 300)
    return result
