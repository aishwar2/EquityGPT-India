"""Portfolio Analyzer endpoints: CSV upload, holdings management, risk & diversification."""

from __future__ import annotations

import importlib.util
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request

from app.api.deps import get_effective_user, get_repo
from app.core.security import normalize_ticker
from app.db.repository import MarketRepository
from app.schemas.market import HoldingInput, PortfolioCSVRequest
from app.services.portfolio_engine import analyze_portfolio, parse_portfolio_csv

router = APIRouter(prefix="/portfolio", tags=["Portfolio Analyzer"])

_HAS_MULTIPART = (
    importlib.util.find_spec("multipart") is not None
    or importlib.util.find_spec("python_multipart") is not None
)


def _build_stock_lookup(repo: MarketRepository) -> dict[str, dict[str, Any]]:
    return {s["ticker"].upper(): s for s in repo.list_stocks(limit=500)}


@router.get("", summary="Analyze current user portfolio")
def get_portfolio_analysis(
    user: dict[str, Any] = Depends(get_effective_user),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Return full P&L, sector allocation, risk score, diversification score, and AI suggestions."""
    portfolio = repo.get_or_create_default_portfolio(int(user["id"]))
    holdings = repo.get_portfolio_holdings(int(portfolio["id"]))
    analysis = analyze_portfolio(holdings, _build_stock_lookup(repo))
    analysis["portfolio_name"] = portfolio["name"]
    return analysis


@router.post("/upload-csv", summary="Upload CSV holdings (Ticker,Qty,BuyPrice) and save portfolio")
def upload_portfolio_csv_text(
    payload: PortfolioCSVRequest,
    user: dict[str, Any] = Depends(get_effective_user),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Parse CSV text (`Ticker,Qty,BuyPrice`), persist holdings, and return full portfolio analytics."""
    try:
        parsed = parse_portfolio_csv(payload.csv_content)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    portfolio = repo.get_or_create_default_portfolio(int(user["id"]))
    holdings = repo.replace_portfolio_holdings(int(portfolio["id"]), parsed)
    analysis = analyze_portfolio(holdings, _build_stock_lookup(repo))
    analysis["portfolio_name"] = portfolio["name"]
    return analysis


@router.post("/upload-file", summary="Upload CSV file (Ticker,Qty,BuyPrice)")
async def upload_portfolio_csv_file(
    request: Request,
    user: dict[str, Any] = Depends(get_effective_user),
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
    analysis = analyze_portfolio(holdings, _build_stock_lookup(repo))
    analysis["portfolio_name"] = portfolio["name"]
    return analysis


@router.post("/analyze-csv", summary="Stateless CSV portfolio preview without persisting")
def preview_portfolio_csv(
    payload: PortfolioCSVRequest,
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Analyze a CSV payload immediately without modifying saved portfolio holdings."""
    try:
        parsed = parse_portfolio_csv(payload.csv_content)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    analysis = analyze_portfolio(parsed, _build_stock_lookup(repo))
    analysis["portfolio_name"] = "CSV Preview"
    return analysis


@router.post("/holdings", summary="Add or average a stock holding")
def add_portfolio_holding(
    payload: HoldingInput,
    user: dict[str, Any] = Depends(get_effective_user),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Add a holding (or average existing position) in the user's portfolio."""
    try:
        symbol = normalize_ticker(payload.ticker)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    portfolio = repo.get_or_create_default_portfolio(int(user["id"]))
    holdings = repo.add_holding(int(portfolio["id"]), symbol, payload.quantity, payload.buy_price)
    analysis = analyze_portfolio(holdings, _build_stock_lookup(repo))
    analysis["portfolio_name"] = portfolio["name"]
    return analysis


@router.delete("/holdings/{ticker}", summary="Remove a stock holding")
def delete_portfolio_holding(
    ticker: str,
    user: dict[str, Any] = Depends(get_effective_user),
    repo: MarketRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Delete a ticker from the user's portfolio."""
    try:
        symbol = normalize_ticker(ticker)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    portfolio = repo.get_or_create_default_portfolio(int(user["id"]))
    holdings = repo.remove_holding(int(portfolio["id"]), symbol)
    analysis = analyze_portfolio(holdings, _build_stock_lookup(repo))
    analysis["portfolio_name"] = portfolio["name"]
    return analysis
