"""Multi-factor Indian Stock Market Scanner Engine."""

from __future__ import annotations

from typing import Any

from app.services.scoring_engine import score_stock


def compute_circuit_limits(stock: dict[str, Any]) -> dict[str, Any]:
    """Calculate daily Lower & Upper Circuit price bands anchored to previous close."""
    cmp = float(stock.get("cmp", 0.0))
    prev_close = float(stock.get("prev_close") or cmp or 0.0)
    exchange = str(stock.get("exchange", "NSE")).upper()
    mcap_cat = str(stock.get("market_cap_category", "Large Cap")).lower()
    beta = float(stock.get("beta", 1.0))

    if exchange == "MCX":
        band_pct = 6.0
    elif "small" in mcap_cat or beta > 1.35:
        band_pct = 5.0
    elif "mid" in mcap_cat:
        band_pct = 10.0
    else:
        band_pct = 10.0

    lower_circuit = round(prev_close * (1.0 - band_pct / 100.0), 2)
    upper_circuit = round(prev_close * (1.0 + band_pct / 100.0), 2)
    if cmp > 0 and (cmp > upper_circuit * 1.12 or cmp < lower_circuit * 0.88):
        lower_circuit = round(cmp * (1.0 - band_pct / 100.0), 2)
        upper_circuit = round(cmp * (1.0 + band_pct / 100.0), 2)
    return {
        "circuit_band_pct": band_pct,
        "lower_circuit": lower_circuit,
        "upper_circuit": upper_circuit,
        "near_upper_circuit": cmp >= upper_circuit * 0.985 if upper_circuit > 0 else False,
        "near_lower_circuit": cmp <= lower_circuit * 1.015 if lower_circuit > 0 else False,
    }


def _enrich_scanner_row(stock: dict[str, Any]) -> dict[str, Any]:
    breakdown = score_stock(stock)
    circuits = compute_circuit_limits(stock)
    enriched = dict(stock)
    enriched.update(
        {
            "ai_score": breakdown.final_score,
            "ai_rating": breakdown.rating,
            "ai_signal": breakdown.signal,
            "risk_level": breakdown.risk_level,
            "reasons": breakdown.reasons,
            **circuits,
        }
    )
    return enriched


def build_scanner_advisory(stocks: list[dict[str, Any]]) -> dict[str, Any]:
    """Build up to 20 Buy equity recommendations and up to 20 Reduce/Sell alerts with circuit bands."""
    enriched = [
        _enrich_scanner_row(s)
        for s in stocks
        if str(s.get("exchange", "NSE")).upper() != "MCX"
    ]

    # Top 20 Buy Picks: prioritize BUY signals & highest composite AI score
    buy_candidates = [s for s in enriched if s["ai_signal"] == "BUY"]
    buy_candidates.sort(key=lambda s: s["ai_score"], reverse=True)
    if len(buy_candidates) < 20:
        seen = {s["ticker"] for s in buy_candidates}
        fallback = [
            s
            for s in sorted(enriched, key=lambda x: x["ai_score"], reverse=True)
            if s["ticker"] not in seen and s["ai_signal"] != "SELL"
        ]
        buy_candidates.extend(fallback[: max(0, 20 - len(buy_candidates))])

    buy_picks = []
    for s in buy_candidates[:20]:
        reason_text = (s.get("reasons") or ["Strong composite AI fundamentals and technical momentum."])[0]
        buy_picks.append(
            {
                "ticker": s["ticker"],
                "name": s["name"],
                "exchange": s.get("exchange", "NSE"),
                "sector": s["sector"],
                "cmp": s["cmp"],
                "prev_close": s["prev_close"],
                "day_change_pct": s["day_change_pct"],
                "lower_circuit": s["lower_circuit"],
                "upper_circuit": s["upper_circuit"],
                "circuit_band_pct": s["circuit_band_pct"],
                "ai_score": s["ai_score"],
                "ai_rating": s["ai_rating"],
                "risk_level": s["risk_level"],
                "reason": reason_text,
            }
        )

    # Sell Fast / Exit Alerts: rank by exit urgency (SELL signal, weak AI score, below DMA, high risk, negative day momentum)
    def _sell_urgency(s: dict[str, Any]) -> float:
        urgency = 100.0 - float(s["ai_score"])
        if s["ai_signal"] == "SELL":
            urgency += 30.0
        elif s["ai_rating"] == "Reduce":
            urgency += 18.0
        if float(s["cmp"]) < float(s.get("dma_50", s["cmp"])):
            urgency += 10.0
        if float(s["cmp"]) < float(s.get("dma_200", s["cmp"])):
            urgency += 12.0
        if float(s["day_change_pct"]) < 0:
            urgency += abs(float(s["day_change_pct"])) * 2.5
        if float(s.get("rsi_14", 50.0)) >= 76.0:
            urgency += 8.0
        return urgency

    buy_tickers = {p["ticker"] for p in buy_picks}
    sell_pool = [s for s in enriched if s["ticker"] not in buy_tickers]
    sell_pool.sort(key=_sell_urgency, reverse=True)

    sell_fast_picks = []
    for s in sell_pool[:20]:
        if s["ai_signal"] == "SELL":
            urgency_label = "Sell Fast"
        elif s["ai_rating"] == "Reduce" or float(s["ai_score"]) < 52:
            urgency_label = "Exit Alert"
        elif float(s.get("rsi_14", 50.0)) >= 75:
            urgency_label = "Book Profits Fast"
        else:
            urgency_label = "Reduce / Watch"

        sell_reasons: list[str] = []
        if float(s["cmp"]) < float(s.get("dma_50", s["cmp"])):
            sell_reasons.append("Trading below 50-DMA")
        if float(s["cmp"]) < float(s.get("dma_200", s["cmp"])):
            sell_reasons.append("Below 200-DMA trend")
        if float(s.get("pe_ratio", 0.0)) > 55 or float(s.get("pe_ratio", 1.0)) <= 0:
            sell_reasons.append(f"Valuation stress ({s['pe_ratio']:.1f}x PE)")
        if float(s.get("debt_to_equity", 0.0)) > 1.0:
            sell_reasons.append(f"High leverage ({s['debt_to_equity']:.2f}x D/E)")
        if float(s.get("day_change_pct", 0.0)) < -0.5:
            sell_reasons.append(f"Selling pressure ({s['day_change_pct']:+.2f}% today)")
        if not sell_reasons:
            sell_reasons.append((s.get("reasons") or ["Lower relative AI conviction vs top Buy peers."])[-1])

        sell_fast_picks.append(
            {
                "ticker": s["ticker"],
                "name": s["name"],
                "exchange": s.get("exchange", "NSE"),
                "sector": s["sector"],
                "cmp": s["cmp"],
                "prev_close": s["prev_close"],
                "day_change_pct": s["day_change_pct"],
                "lower_circuit": s["lower_circuit"],
                "upper_circuit": s["upper_circuit"],
                "circuit_band_pct": s["circuit_band_pct"],
                "ai_score": s["ai_score"],
                "ai_rating": s["ai_rating"],
                "urgency": urgency_label,
                "reason": " · ".join(sell_reasons[:2]),
            }
        )

    return {
        "buy_picks": buy_picks,
        "sell_fast_picks": sell_fast_picks,
        "note": "Circuit bands are algorithmic estimates anchored to previous close (±5%/±10% equities, ±6% MCX); verify exchange-notified bands before placing orders.",
    }


def scan_stocks(
    stocks: list[dict[str, Any]],
    *,
    preset: str | None = None,
    min_pe: float | None = None,
    max_pe: float | None = None,
    min_roe: float | None = None,
    max_debt_equity: float | None = None,
    min_revenue_growth: float | None = None,
    min_market_cap_cr: float | None = None,
    max_market_cap_cr: float | None = None,
    market_cap_category: str | None = None,
    sector: str | None = None,
    max_cmp: float | None = None,
) -> list[dict[str, Any]]:
    """Filter and rank stocks by fundamental filters or strategic presets."""
    preset_key = (preset or "").strip().lower()

    results: list[dict[str, Any]] = []
    for stock in stocks:
        pe = float(stock["pe_ratio"])
        roe = float(stock["roe"])
        debt = float(stock["debt_to_equity"])
        rev_g = float(stock["revenue_growth_yoy"])
        prof_g = float(stock["profit_growth_yoy"])
        mcap = float(stock["market_cap_cr"])
        cmp = float(stock["cmp"])
        div_y = float(stock.get("dividend_yield", 0.0))
        rsi = float(stock.get("rsi_14", 50.0))
        dma_50 = float(stock.get("dma_50", cmp))
        dma_200 = float(stock.get("dma_200", cmp))

        if min_pe is not None and pe < min_pe:
            continue
        if max_pe is not None and pe > max_pe:
            continue
        if min_roe is not None and roe < min_roe:
            continue
        if max_debt_equity is not None and debt > max_debt_equity:
            continue
        if min_revenue_growth is not None and rev_g < min_revenue_growth:
            continue
        if min_market_cap_cr is not None and mcap < min_market_cap_cr:
            continue
        if max_market_cap_cr is not None and mcap > max_market_cap_cr:
            continue
        if market_cap_category and market_cap_category.lower() != "all":
            if stock["market_cap_category"].lower() != market_cap_category.lower():
                continue
        if sector and sector.lower() != "all":
            if stock["sector"].lower() != sector.lower():
                continue
        if max_cmp is not None and cmp > max_cmp:
            continue

        # Preset filters
        if preset_key in {"growth", "top_growth", "top growth stocks"}:
            if rev_g < 15.0 and prof_g < 20.0:
                continue
        elif preset_key in {"value", "value_stocks", "value stocks"}:
            if pe > 26.0 or roe < 13.0:
                continue
        elif preset_key in {"momentum", "momentum_stocks", "momentum stocks"}:
            if not (cmp >= dma_50 and rsi >= 54.0):
                continue
        elif preset_key in {"dividend", "dividend_stocks", "dividend stocks"}:
            if div_y < 1.2:
                continue

        breakdown = score_stock(stock)
        circuits = compute_circuit_limits(stock)
        enriched = dict(stock)
        enriched.update(
            {
                "ai_score": breakdown.final_score,
                "ai_rating": breakdown.rating,
                "ai_signal": breakdown.signal,
                **circuits,
            }
        )
        results.append(enriched)

    if preset_key in {"growth", "top_growth", "top growth stocks"}:
        results.sort(key=lambda s: (s["revenue_growth_yoy"] + s["profit_growth_yoy"]), reverse=True)
    elif preset_key in {"value", "value_stocks", "value stocks"}:
        results.sort(key=lambda s: (s["roe"] / max(s["pe_ratio"], 1.0)), reverse=True)
    elif preset_key in {"momentum", "momentum_stocks", "momentum stocks"}:
        results.sort(key=lambda s: (s["rsi_14"] + s["volume_ratio"] * 10.0), reverse=True)
    elif preset_key in {"dividend", "dividend_stocks", "dividend stocks"}:
        results.sort(key=lambda s: s["dividend_yield"], reverse=True)
    else:
        results.sort(key=lambda s: s["ai_score"], reverse=True)

    return results
