"""Market mover rankings derived from the tracked stock universe."""

from __future__ import annotations

from typing import Any


def top_market_movers(
    stocks: list[dict[str, Any]],
    limit: int = 20,
) -> dict[str, list[dict[str, Any]]]:
    """Return the strongest gainers and weakest losers by current daily move."""
    valid_stocks = [
        stock for stock in stocks
        if stock.get("ticker") and stock.get("day_change_pct") is not None
    ]
    return {
        "gainers": sorted(
            valid_stocks,
            key=lambda stock: float(stock["day_change_pct"]),
            reverse=True,
        )[:limit],
        "losers": sorted(
            valid_stocks,
            key=lambda stock: float(stock["day_change_pct"]),
        )[:limit],
    }


def portfolio_top_market_movers(
    holdings: list[dict[str, Any]],
    stocks: list[dict[str, Any]],
    limit: int = 20,
) -> dict[str, list[dict[str, Any]]]:
    """Filter today's market top movers down to symbols held in the portfolio."""
    held_tickers = {
        str(holding.get("ticker") or "").strip().upper()
        for holding in holdings
        if holding.get("ticker")
    }
    movers = top_market_movers(stocks, limit=limit)
    return {
        direction: [
            {
                "ticker": str(stock["ticker"]).upper(),
                "name": str(stock.get("name") or stock["ticker"]),
                "cmp": float(stock.get("cmp") or 0.0),
                "day_change_pct": float(stock["day_change_pct"]),
                "market_rank": rank,
            }
            for rank, stock in enumerate(movers[direction], start=1)
            if str(stock["ticker"]).strip().upper() in held_tickers
        ]
        for direction in ("gainers", "losers")
    }


def calculate_ten_session_performance(
    stock: dict[str, Any],
    history: list[dict[str, Any]],
    sessions: int = 10,
) -> dict[str, Any] | None:
    """Calculate an actual close-to-close return across the requested trading sessions."""
    dated_closes = []
    for point in history:
        date = str(point.get("date") or "").strip()
        close = point.get("close", point.get("price"))
        try:
            close_value = float(close)
        except (TypeError, ValueError):
            continue
        if date and close_value > 0:
            dated_closes.append((date, close_value))

    dated_closes.sort(key=lambda point: point[0])
    if sessions < 1 or len(dated_closes) <= sessions:
        return None

    start_date, start_price = dated_closes[-(sessions + 1)]
    end_date, end_price = dated_closes[-1]
    return {
        "ticker": str(stock.get("ticker") or "").upper(),
        "name": str(stock.get("name") or stock.get("ticker") or ""),
        "exchange": str(stock.get("exchange") or "NSE").upper(),
        "start_date": start_date,
        "end_date": end_date,
        "start_price": round(start_price, 2),
        "current_price": round(end_price, 2),
        "change_pct": round(((end_price - start_price) / start_price) * 100.0, 2),
    }
