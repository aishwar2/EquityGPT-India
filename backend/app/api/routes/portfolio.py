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
from app.schemas.market import HoldingInput, PortfolioCSVRequest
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

    for item in holdings:
        sym = str(item.get("ticker") or "").strip().upper()
        if not sym or sym in lookup:
            continue
        cached_stock = None if force_sync else repo.get_stock_by_ticker(sym)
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
    force_sync: bool = False,
) -> dict[str, Any]:
    lookup = await _resolve_portfolio_lookup(holdings, repo, force_sync=force_sync)
    analysis = analyze_portfolio(holdings, lookup)
    analysis["portfolio_name"] = portfolio_name
    return analysis


@router.get("", summary="Analyze current user portfolio")
async def get_portfolio_analysis(
    user: dict[str, Any] = Depends(get_current_user),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Return full P&L, sector allocation, risk score, diversification score, and AI suggestions."""
    portfolio = repo.get_or_create_default_portfolio(int(user["id"]))
    holdings = repo.get_portfolio_holdings(int(portfolio["id"]))
    return await _analyze_holdings(holdings, repo, portfolio_name=str(portfolio["name"]))


@router.post("/sync", summary="Refresh live market prices for all portfolio holdings")
async def sync_portfolio_prices(
    user: dict[str, Any] = Depends(get_current_user),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Force live quote & fundamental sync across every holding in the user's portfolio."""
    portfolio = repo.get_or_create_default_portfolio(int(user["id"]))
    holdings = repo.get_portfolio_holdings(int(portfolio["id"]))
    return await _analyze_holdings(holdings, repo, portfolio_name=str(portfolio["name"]), force_sync=True)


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
