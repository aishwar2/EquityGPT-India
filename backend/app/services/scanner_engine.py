"""Multi-factor Indian Stock Market Scanner Engine."""

from __future__ import annotations

from typing import Any

from app.services.scoring_engine import score_stock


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
        enriched = dict(stock)
        enriched.update(
            {
                "ai_score": breakdown.final_score,
                "ai_rating": breakdown.rating,
                "ai_signal": breakdown.signal,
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
