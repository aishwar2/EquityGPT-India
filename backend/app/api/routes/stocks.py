"""Stock universe, search, sector metadata, and Market Pulse dashboard endpoints."""

from __future__ import annotations

from collections import defaultdict
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query

from app.api.deps import get_current_user, get_repo
from app.core.cache import get_cache
from app.core.security import normalize_ticker
from app.db.repository import MarketRepository
from app.services.ipo_engine import evaluate_ipo
from app.services.live_market_sync import LiveMarketSyncService
from app.services.news_engine import NewsEngine, ist_today_bounds
from app.services.scoring_engine import score_stock

router = APIRouter(tags=["Stocks & Market Pulse"], dependencies=[Depends(get_current_user)])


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


@router.get("/dashboard", summary="Market Pulse Dashboard Overview")
async def dashboard_overview(repo: MarketRepository = Depends(get_repo)) -> dict[str, Any]:
    """Return Indian market indices, top AI picks, gainers, sector heatmap, IPO highlights, and today's news."""
    today_str, today_start_utc = ist_today_bounds()
    cache = get_cache()
    cache_key = f"dashboard:overview:{today_str}"
    cached = cache.get_json(cache_key)
    if cached is not None:
        return cached

    await NewsEngine(repo).ensure_todays_news()

    stocks = repo.list_stocks(limit=100)
    scored = []
    sector_changes: dict[str, list[float]] = defaultdict(list)

    for s in stocks:
        sc = score_stock(s)
        scored.append({**s, "ai_score": sc.final_score, "ai_rating": sc.rating, "ai_signal": sc.signal})
        sector_changes[s["sector"]].append(float(s["day_change_pct"]))

    top_picks = sorted(scored, key=lambda x: x["ai_score"], reverse=True)[:5]
    top_gainers = sorted(scored, key=lambda x: x["day_change_pct"], reverse=True)[:5]
    sector_heatmap = [
        {
            "sector": sec,
            "avg_change_pct": round(sum(vals) / len(vals), 2),
            "stock_count": len(vals),
        }
        for sec, vals in sorted(sector_changes.items())
    ]

    indices = cache.get_json("live:indices") or [
        {"name": "NIFTY 50", "value": 24677.80, "change": 182.45, "change_pct": 0.74},
        {"name": "SENSEX", "value": 81709.12, "change": 568.90, "change_pct": 0.70},
        {"name": "BANK NIFTY", "value": 53509.50, "change": 412.30, "change_pct": 0.78},
        {"name": "INDIA VIX", "value": 14.18, "change": -0.46, "change_pct": -3.14},
    ]

    ipos = [evaluate_ipo(i) for i in repo.list_ipos() if i["status"] == "open"][:3]
    news = repo.list_news(limit=4, published_after=today_start_utc) or repo.list_news(limit=4)

    payload = {
        "indices": indices,
        "sync_status": cache.get_json("live:sync_status"),
        "market_breadth": {
            "advances": sum(1 for s in stocks if float(s["day_change_pct"]) >= 0),
            "declines": sum(1 for s in stocks if float(s["day_change_pct"]) < 0),
            "total_tracked": len(stocks),
        },
        "top_ai_picks": top_picks,
        "top_gainers": top_gainers,
        "sector_heatmap": sector_heatmap,
        "open_ipos": ipos,
        "latest_news": news,
    }
    cache.set_json(cache_key, payload, ttl_seconds=45)
    return payload
