"""Portfolio analytics & CSV ingestion engine for Indian equity portfolios."""

from __future__ import annotations

import csv
import io
import re
from collections import defaultdict
from typing import Any

from app.core.security import normalize_ticker
from app.services.scoring_engine import compute_risk_score, score_stock


def parse_portfolio_csv(csv_text: str) -> list[dict[str, Any]]:
    """Parse CSV/TSV rows formatted as `Ticker,Qty,BuyPrice` into validated holding records."""
    cleaned = (csv_text or "").lstrip("\ufeff").strip()
    if not cleaned:
        raise ValueError("CSV payload is empty.")

    sample_line = cleaned.splitlines()[0]
    delimiter = "\t" if "\t" in sample_line and "," not in sample_line else (";" if ";" in sample_line and "," not in sample_line else ",")

    reader = csv.DictReader(io.StringIO(cleaned), delimiter=delimiter)
    if not reader.fieldnames:
        raise ValueError("CSV must contain headers: Ticker,Qty,BuyPrice.")

    normalized_headers = {
        re.sub(r"[^a-z]", "", h.lower()): h
        for h in reader.fieldnames
        if h and h.strip()
    }
    ticker_col = (
        normalized_headers.get("ticker")
        or normalized_headers.get("symbol")
        or normalized_headers.get("stock")
        or normalized_headers.get("instrument")
        or normalized_headers.get("scrip")
    )
    qty_col = (
        normalized_headers.get("qty")
        or normalized_headers.get("quantity")
        or normalized_headers.get("shares")
    )
    price_col = (
        normalized_headers.get("buyprice")
        or normalized_headers.get("avgprice")
        or normalized_headers.get("averageprice")
        or normalized_headers.get("avgcost")
        or normalized_headers.get("price")
    )

    if not ticker_col or not qty_col or not price_col:
        raise ValueError("CSV must include columns: Ticker, Qty, BuyPrice.")

    aggregated: dict[str, dict[str, float]] = {}
    for idx, row in enumerate(reader, start=2):
        raw_ticker = (row.get(ticker_col) or "").strip()
        if not raw_ticker:
            continue
        ticker = normalize_ticker(raw_ticker)
        try:
            qty = float((row.get(qty_col) or "").replace(",", "").strip())
            buy_price = float(
                (row.get(price_col) or "")
                .replace(",", "")
                .replace("₹", "")
                .replace("Rs.", "")
                .replace("Rs", "")
                .strip()
            )
        except ValueError as exc:
            raise ValueError(f"Invalid numeric value on CSV line {idx} for {ticker}.") from exc

        if qty <= 0 or buy_price <= 0:
            raise ValueError(f"Quantity and BuyPrice must be positive on CSV line {idx}.")

        if ticker in aggregated:
            prev = aggregated[ticker]
            new_qty = prev["quantity"] + qty
            new_avg = (prev["quantity"] * prev["buy_price"] + qty * buy_price) / new_qty
            aggregated[ticker] = {"quantity": new_qty, "buy_price": round(new_avg, 2)}
        else:
            aggregated[ticker] = {"quantity": qty, "buy_price": round(buy_price, 2)}

    if not aggregated:
        raise ValueError("No valid stock rows found in CSV.")

    return [{"ticker": t, "quantity": v["quantity"], "buy_price": v["buy_price"]} for t, v in aggregated.items()]


def analyze_portfolio(
    holdings: list[dict[str, Any]],
    stock_lookup: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    """Compute portfolio valuation, P&L, sector weights, HHI diversification, risk, and suggestions."""
    if not holdings:
        return {
            "total_invested": 0.0,
            "current_value": 0.0,
            "total_pnl": 0.0,
            "total_pnl_pct": 0.0,
            "day_pnl": 0.0,
            "day_pnl_pct": 0.0,
            "risk_score": 0.0,
            "risk_level": "Low",
            "diversification_score": 0.0,
            "holdings": [],
            "sector_allocation": [],
            "overexposure_alerts": [],
            "suggestions": [
                "Upload a CSV (Ticker,Qty,BuyPrice) or add NSE stocks to receive AI portfolio diagnostics."
            ],
        }

    enriched: list[dict[str, Any]] = []
    total_invested = 0.0
    current_value = 0.0
    prev_value = 0.0

    for item in holdings:
        ticker = str(item["ticker"]).upper()
        qty = float(item["quantity"])
        buy_price = float(item["buy_price"])
        invested = qty * buy_price

        stock = stock_lookup.get(ticker)
        if stock:
            cmp = float(stock["cmp"])
            prev_close = float(stock["prev_close"])
            sector = str(stock["sector"])
            name = str(stock["name"])
            risk_score_val, _, _ = compute_risk_score(stock)
            rec = score_stock(stock)
            ai_rating = rec.rating
            ai_score = rec.final_score
        else:
            cmp = buy_price
            prev_close = buy_price
            sector = "Unclassified"
            name = ticker
            risk_score_val = 55.0
            ai_rating = "Hold"
            ai_score = 50.0

        cur_val = qty * cmp
        pnl = cur_val - invested
        pnl_pct = (pnl / invested) * 100.0 if invested > 0 else 0.0

        total_invested += invested
        current_value += cur_val
        prev_value += qty * prev_close

        enriched.append(
            {
                "ticker": ticker,
                "name": name,
                "sector": sector,
                "quantity": round(qty, 2),
                "buy_price": round(buy_price, 2),
                "cmp": round(cmp, 2),
                "invested_value": round(invested, 2),
                "current_value": round(cur_val, 2),
                "pnl": round(pnl, 2),
                "pnl_pct": round(pnl_pct, 2),
                "risk_score": round(risk_score_val, 1),
                "ai_rating": ai_rating,
                "ai_score": round(ai_score, 1),
            }
        )

    sector_totals: dict[str, float] = defaultdict(float)
    weighted_risk = 0.0
    stock_hhi = 0.0

    for row in enriched:
        weight = (row["current_value"] / current_value) * 100.0 if current_value > 0 else 0.0
        row["weight_pct"] = round(weight, 2)
        sector_totals[row["sector"]] += weight
        weighted_risk += (weight / 100.0) * row["risk_score"]
        stock_hhi += (weight / 100.0) ** 2

    sector_hhi = sum((w / 100.0) ** 2 for w in sector_totals.values())
    # Combine stock spread and sector spread into 0-100 Diversification Score
    stock_div = (1.0 - stock_hhi) * 100.0
    sector_div = (1.0 - sector_hhi) * 100.0
    count_bonus = min(len(enriched) * 3.5, 18.0)
    diversification_score = max(0.0, min(100.0, round(0.50 * stock_div + 0.35 * sector_div + count_bonus, 1)))

    # Concentration increases portfolio risk slightly
    concentration_penalty = max(0.0, (100.0 - diversification_score) * 0.15)
    portfolio_risk_score = max(5.0, min(98.0, round(weighted_risk + concentration_penalty, 1)))
    if portfolio_risk_score < 35:
        risk_level = "Low"
    elif portfolio_risk_score < 55:
        risk_level = "Moderate"
    elif portfolio_risk_score < 72:
        risk_level = "Elevated"
    else:
        risk_level = "High"

    sector_allocation = [
        {"sector": sec, "weight_pct": round(w, 2), "value": round((w / 100.0) * current_value, 2)}
        for sec, w in sorted(sector_totals.items(), key=lambda x: x[1], reverse=True)
    ]

    overexposure_alerts: list[str] = []
    suggestions: list[str] = []

    for row in sorted(enriched, key=lambda r: r["weight_pct"], reverse=True):
        if row["weight_pct"] >= 25.0:
            overexposure_alerts.append(
                f"Single-stock concentration: {row['ticker']} accounts for {row['weight_pct']:.1f}% of portfolio (recommended cap < 20%)."
            )
        if row["ai_rating"] in {"Reduce", "Sell"}:
            suggestions.append(
                f"Review {row['ticker']} ({row['ai_rating']}, AI Score {row['ai_score']}/100): consider trimming on rallies."
            )

    for sec_row in sector_allocation:
        if sec_row["weight_pct"] >= 35.0:
            overexposure_alerts.append(
                f"Sector overexposure: {sec_row['sector']} represents {sec_row['weight_pct']:.1f}% of capital."
            )

    if len(enriched) < 5:
        suggestions.append(
            f"Portfolio holds only {len(enriched)} stock(s). Adding 4-6 uncorrelated Large/Mid Cap leaders can improve diversification."
        )
    if len(sector_allocation) < 3:
        suggestions.append(
            "Consider diversifying across defensive sectors like Healthcare (SUNPHARMA), FMCG (ITC), or IT (TCS/INFY)."
        )
    if not overexposure_alerts:
        suggestions.append(
            "Position sizing looks disciplined with no single stock >25% or sector >35% concentration breach."
        )
    if not suggestions:
        suggestions.append("Portfolio quality is well balanced; rebalance annually to lock gains and maintain target weights.")

    total_pnl = current_value - total_invested
    total_pnl_pct = (total_pnl / total_invested) * 100.0 if total_invested > 0 else 0.0
    day_pnl = current_value - prev_value
    day_pnl_pct = (day_pnl / prev_value) * 100.0 if prev_value > 0 else 0.0

    enriched.sort(key=lambda r: r["current_value"], reverse=True)

    return {
        "total_invested": round(total_invested, 2),
        "current_value": round(current_value, 2),
        "total_pnl": round(total_pnl, 2),
        "total_pnl_pct": round(total_pnl_pct, 2),
        "day_pnl": round(day_pnl, 2),
        "day_pnl_pct": round(day_pnl_pct, 2),
        "risk_score": portfolio_risk_score,
        "risk_level": risk_level,
        "diversification_score": diversification_score,
        "holdings": enriched,
        "sector_allocation": sector_allocation,
        "overexposure_alerts": overexposure_alerts,
        "suggestions": suggestions[:5],
    }
