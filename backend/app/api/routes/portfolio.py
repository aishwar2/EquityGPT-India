"""Portfolio Analyzer endpoints: CSV upload, holdings management, risk & diversification."""

from __future__ import annotations

import asyncio
import importlib.util
import os
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request

from app.api.deps import get_current_user, get_repo
from app.core.security import normalize_ticker
from app.db.repository import MarketRepository
from app.schemas.market import (
    HoldingInput,
    PortfolioCSVRequest,
    PortfolioHistorySyncRequest,
    TrackedMutualFundsSyncRequest,
    WatchlistSendAlertRequest,
)
from app.services.alert_service import send_user_portfolio_news_alert
from app.services.live_market_sync import LiveMarketSyncService
from app.services.portfolio_engine import analyze_portfolio, parse_portfolio_csv

router = APIRouter(
    prefix="/portfolio",
    tags=["Portfolio Analyzer"],
    dependencies=[Depends(get_current_user)],
)

_HAS_MULTIPART = (
    importlib.util.find_spec("multipart") is not None
    or importlib.util.find_spec("python_multipart") is not None
)


def _live_resolution_enabled() -> bool:
    return not os.getenv("PYTEST_CURRENT_TEST")


async def _resolve_portfolio_lookup(
    holdings: list[dict[str, Any]],
    repo: MarketRepository,
    *,
    force_sync: bool = False,
) -> dict[str, dict[str, Any]]:
    """Build stock lookup for all holdings, resolving missing NSE/BSE/MCX tickers live."""
    lookup: dict[str, dict[str, Any]] = {}
    to_fetch: list[str] = []
    db_stocks = (
        {}
        if force_sync
        else {str(s["ticker"]).upper(): s for s in repo.list_stocks(limit=500)}
    )

    for item in holdings:
        sym = str(item.get("ticker") or "").strip().upper()
        if not sym or sym in lookup:
            continue
        cached_stock = db_stocks.get(sym)
        if cached_stock is not None:
            lookup[sym] = cached_stock
        elif sym not in to_fetch:
            to_fetch.append(sym)

    if to_fetch and (force_sync or _live_resolution_enabled()):
        service = LiveMarketSyncService(repo)
        semaphore = asyncio.Semaphore(5)

        async def _fetch_one(ticker_sym: str) -> tuple[str, dict[str, Any] | None]:
            async with semaphore:
                try:
                    stock, _, _ = await service.resolve_and_sync_instrument(ticker_sym, exchange="AUTO")
                    return ticker_sym, stock
                except Exception:
                    return ticker_sym, repo.get_stock_by_ticker(ticker_sym)

        resolved_pairs = await asyncio.gather(*(_fetch_one(sym) for sym in to_fetch))
        for sym, stock in resolved_pairs:
            if stock is not None:
                lookup[sym] = stock

    return lookup


async def _analyze_holdings(
    holdings: list[dict[str, Any]],
    repo: MarketRepository,
    *,
    portfolio_name: str,
    user_id: int | None = None,
    force_sync: bool = False,
) -> dict[str, Any]:
    lookup = await _resolve_portfolio_lookup(holdings, repo, force_sync=force_sync)
    analysis = analyze_portfolio(holdings, lookup)
    analysis["portfolio_name"] = portfolio_name

    # Attach live news alerts matching user's Portfolio & Watchlist stocks
    portfolio_tickers = {str(h.get("ticker") or "").upper() for h in holdings}
    watch_tickers = (
        {str(w.get("ticker") or "").upper() for w in repo.list_watchlist(user_id)}
        if user_id is not None
        else set()
    )
    tracked = portfolio_tickers | watch_tickers
    all_news = repo.list_news(limit=40)
    news_alerts: list[dict[str, Any]] = []
    for n in all_news:
        rel = {t.strip().upper() for t in str(n.get("related_tickers") or "").split(",") if t.strip()}
        matched = sorted(rel & tracked)
        if matched:
            scope = []
            if rel & portfolio_tickers:
                scope.append("Portfolio")
            if rel & watch_tickers:
                scope.append("Watchlist")
            news_alerts.append({**n, "matched_tickers": matched, "matched_scope": " & ".join(scope)})
    if not news_alerts and all_news:
        news_alerts = [{**n, "matched_tickers": [], "matched_scope": "Market"} for n in all_news[:5]]
    analysis["news_alerts"] = news_alerts[:12]
    return analysis


@router.get("", summary="Analyze current user portfolio")
async def get_portfolio_analysis(
    user: dict[str, Any] = Depends(get_current_user),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Return full P&L, month-wise P&L, sector allocation, news alerts, and AI suggestions."""
    user_id = int(user["id"])
    portfolio = repo.get_or_create_default_portfolio(user_id)
    holdings = repo.get_portfolio_holdings(int(portfolio["id"]))
    return await _analyze_holdings(holdings, repo, portfolio_name=str(portfolio["name"]), user_id=user_id)


@router.get("/history", summary="Get account portfolio performance history")
async def get_portfolio_history(
    user: dict[str, Any] = Depends(get_current_user),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Return saved end-of-visit portfolio history for the signed-in user."""
    items = repo.list_portfolio_history(int(user["id"]))
    return {"items": items}


@router.put("/history", summary="Sync account portfolio performance history")
async def sync_portfolio_history(
    payload: PortfolioHistorySyncRequest,
    user: dict[str, Any] = Depends(get_current_user),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Upsert daily snapshots owned by the authenticated account."""
    items = repo.save_portfolio_history(
        int(user["id"]),
        [item.model_dump(mode="json") for item in payload.items],
    )
    return {"items": items}


@router.get("/mutual-funds", summary="Get account tracked mutual funds")
async def get_tracked_mutual_funds(
    user: dict[str, Any] = Depends(get_current_user),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Return tracked fund positions for the signed-in user."""
    return {"funds": repo.list_tracked_mutual_funds(int(user["id"]))}


@router.put("/mutual-funds", summary="Sync account tracked mutual funds")
async def sync_tracked_mutual_funds(
    payload: TrackedMutualFundsSyncRequest,
    user: dict[str, Any] = Depends(get_current_user),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Replace the signed-in user's tracked mutual fund positions."""
    funds = [fund.model_dump(mode="json") for fund in payload.funds]
    return {"funds": repo.replace_tracked_mutual_funds(int(user["id"]), funds)}


@router.post("/sync", summary="Refresh live market prices for all portfolio holdings")
async def sync_portfolio_prices(
    user: dict[str, Any] = Depends(get_current_user),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Force live quote & fundamental sync across every holding in the user's portfolio."""
    user_id = int(user["id"])
    portfolio = repo.get_or_create_default_portfolio(user_id)
    holdings = repo.get_portfolio_holdings(int(portfolio["id"]))
    return await _analyze_holdings(
        holdings,
        repo,
        portfolio_name=str(portfolio["name"]),
        user_id=user_id,
        force_sync=True,
    )


@router.post("/alerts/send-now", summary="Send Portfolio, Watchlist & News alert email")
async def send_portfolio_alert_now(
    payload: WatchlistSendAlertRequest | None = None,
    user: dict[str, Any] = Depends(get_current_user),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Email a combined Portfolio P&L, Watchlist, and Stock News alert report immediately."""
    recipient = (payload.recipient_email if payload else None) or str(user.get("alert_email") or "")
    if not recipient and "@" in str(user.get("email") or ""):
        recipient = str(user["email"])
    if not recipient or "@" not in recipient or "." not in recipient.split("@")[-1]:
        raise HTTPException(status_code=422, detail="Please enter a valid recipient email address.")
    try:
        return await send_user_portfolio_news_alert(repo, user, recipient_email=recipient)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Unable to deliver portfolio alert: {exc}") from exc


@router.post("/upload-csv", summary="Upload CSV holdings (Ticker,Qty,BuyPrice) and save portfolio")
async def upload_portfolio_csv_text(
    payload: PortfolioCSVRequest,
    user: dict[str, Any] = Depends(get_current_user),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Parse CSV text (`Ticker,Qty,BuyPrice`), persist holdings, and return full portfolio analytics."""
    try:
        parsed = parse_portfolio_csv(payload.csv_content)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    portfolio = repo.get_or_create_default_portfolio(int(user["id"]))
    holdings = repo.replace_portfolio_holdings(int(portfolio["id"]), parsed)
    return await _analyze_holdings(holdings, repo, portfolio_name=str(portfolio["name"]))


@router.post("/upload-file", summary="Upload CSV file (Ticker,Qty,BuyPrice)")
async def upload_portfolio_csv_file(
    request: Request,
    user: dict[str, Any] = Depends(get_current_user),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Upload a .csv file (multipart/form-data or text/csv) formatted as `Ticker,Qty,BuyPrice`."""
    content_type = (request.headers.get("content-type") or "").lower()
    if "multipart/form-data" in content_type and _HAS_MULTIPART:
        form = await request.form()
        uploaded = form.get("file")
        if uploaded is None or not hasattr(uploaded, "read"):
            raise HTTPException(status_code=422, detail="Missing 'file' field in multipart upload.")
        content = await uploaded.read()
    else:
        content = await request.body()

    if len(content) > 512_000:
        raise HTTPException(status_code=413, detail="CSV file exceeds 512KB limit.")
    try:
        csv_text = content.decode("utf-8")
        parsed = parse_portfolio_csv(csv_text)
    except (UnicodeDecodeError, ValueError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    portfolio = repo.get_or_create_default_portfolio(int(user["id"]))
    holdings = repo.replace_portfolio_holdings(int(portfolio["id"]), parsed)
    return await _analyze_holdings(holdings, repo, portfolio_name=str(portfolio["name"]))


@router.post("/analyze-csv", summary="Stateless CSV portfolio preview without persisting")
async def preview_portfolio_csv(
    payload: PortfolioCSVRequest,
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Analyze a CSV payload immediately without modifying saved portfolio holdings."""
    try:
        parsed = parse_portfolio_csv(payload.csv_content)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return await _analyze_holdings(parsed, repo, portfolio_name="CSV Preview")


@router.post("/holdings", summary="Add or average a stock holding")
async def add_portfolio_holding(
    payload: HoldingInput,
    user: dict[str, Any] = Depends(get_current_user),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Add a holding (or average existing position) in the user's portfolio."""
    try:
        symbol = normalize_ticker(payload.ticker)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    portfolio = repo.get_or_create_default_portfolio(int(user["id"]))
    holdings = repo.add_holding(int(portfolio["id"]), symbol, payload.quantity, payload.buy_price)
    return await _analyze_holdings(holdings, repo, portfolio_name=str(portfolio["name"]))


@router.delete("/holdings/{ticker}", summary="Remove a stock holding")
async def delete_portfolio_holding(
    ticker: str,
    user: dict[str, Any] = Depends(get_current_user),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Delete a ticker from the user's portfolio."""
    try:
        symbol = normalize_ticker(ticker)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    portfolio = repo.get_or_create_default_portfolio(int(user["id"]))
    holdings = repo.remove_holding(int(portfolio["id"]), symbol)
    return await _analyze_holdings(holdings, repo, portfolio_name=str(portfolio["name"]))
