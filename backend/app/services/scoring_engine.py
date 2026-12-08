"""AI Recommendation & Multi-Factor Quantitative Scoring Engine for Indian Equities."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any


def _clamp(value: float, low: float = 0.0, high: float = 100.0) -> float:
    return max(low, min(high, round(value, 2)))


@dataclass(frozen=True)
class ScoreBreakdown:
    ticker: str
    fundamental_score: float
    technical_score: float
    growth_score: float
    risk_score: float
    final_score: float
    rating: str  # Strong Buy | Buy | Hold | Reduce | Sell
    signal: str  # BUY | HOLD | SELL
    risk_level: str  # Low | Moderate | Elevated | High
    reasons: list[str]

    def to_dict(self) -> dict[str, Any]:
        return {
            "ticker": self.ticker,
            "fundamental_score": self.fundamental_score,
            "technical_score": self.technical_score,
            "growth_score": self.growth_score,
            "risk_score": self.risk_score,
            "final_score": self.final_score,
            "rating": self.rating,
            "signal": self.signal,
            "risk_level": self.risk_level,
            "reasons": self.reasons,
        }


def compute_fundamental_score(stock: dict[str, Any]) -> tuple[float, list[str]]:
    """Evaluate valuation, capital efficiency, leverage, and institutional ownership (0-100)."""
    reasons: list[str] = []
    score = 50.0

    exchange = str(stock.get("exchange", "NSE")).upper()
    sector = str(stock.get("sector", "")).lower()
    if exchange == "MCX" or "commodit" in sector:
        cmp = float(stock.get("cmp", 100.0))
        low_52w = float(stock.get("low_52w", cmp * 0.8))
        high_52w = max(float(stock.get("high_52w", cmp * 1.2)), low_52w + 1.0)
        range_pos = (cmp - low_52w) / (high_52w - low_52w)
        vol_ratio = float(stock.get("volume_ratio", 1.0))

        if 0.35 <= range_pos <= 0.85:
            score += 14
            reasons.append("MCX benchmark trading in healthy institutional accumulation band of its 52-week range.")
        elif range_pos > 0.85:
            score += 8
            reasons.append("Strong macro demand momentum pushing commodity near 52-week highs.")
        else:
            score += 4
            reasons.append("Commodity trading near lower 52-week support zone with mean-reversion potential.")

        if vol_ratio >= 1.1:
            score += 8
            reasons.append(f"Active MCX/global futures liquidity (volume ratio {vol_ratio:.2f}x).")
        else:
            score += 4
        return _clamp(score), reasons

    pe = float(stock.get("pe_ratio", 25.0))
    sector_pe = max(float(stock.get("sector_pe", 24.0)), 1.0)
    roe = float(stock.get("roe", 12.0))
    roce = float(stock.get("roce", 14.0))
    debt_eq = float(stock.get("debt_to_equity", 0.5))
    promoter = float(stock.get("promoter_holding", 40.0))
    fii = float(stock.get("fii_holding", 15.0))
    dii = float(stock.get("dii_holding", 15.0))

    # Valuation relative to sector PE
    pe_ratio_rel = pe / sector_pe if pe > 0 else 2.5
    if pe <= 0:
        score -= 18
        reasons.append("Negative earnings (unprofitable on trailing basis) weighs on valuation score.")
    elif pe_ratio_rel <= 0.85:
        score += 14
        reasons.append(f"Attractive valuation at {pe:.1f}x PE vs sector average {sector_pe:.1f}x.")
    elif pe_ratio_rel <= 1.15:
        score += 7
        reasons.append(f"Reasonable valuation ({pe:.1f}x PE) aligned with sector benchmark ({sector_pe:.1f}x).")
    elif pe_ratio_rel >= 1.6:
        score -= 10
        reasons.append(f"Rich valuation multiple at {pe:.1f}x PE compared to sector PE of {sector_pe:.1f}x.")

    # Return on Equity & Capital Employed
    if roe >= 22:
        score += 16
        reasons.append(f"Superior capital efficiency with ROE of {roe:.1f}% and ROCE of {roce:.1f}%.")
    elif roe >= 15:
        score += 10
        reasons.append(f"Healthy profitability with ROE at {roe:.1f}% and ROCE at {roce:.1f}%.")
    elif roe < 10:
        score -= 10
        reasons.append(f"Sub-par ROE of {roe:.1f}% indicates muted return on shareholder equity.")

    if roce >= 24:
        score += 8
    elif roce < 11 and "bank" not in sector and "finance" not in sector:
        score -= 6

    # Balance sheet leverage (banks naturally carry higher financial debt)
    is_financial = any(k in sector for k in ("bank", "finance", "nbfc", "insurance"))
    if not is_financial:
        if debt_eq <= 0.15:
            score += 10
            reasons.append(f"Virtually debt-free balance sheet (Debt/Equity: {debt_eq:.2f}x).")
        elif debt_eq <= 0.6:
            score += 4
        elif debt_eq > 1.2:
            score -= 12
            reasons.append(f"Elevated leverage with Debt/Equity at {debt_eq:.2f}x.")
    else:
        if roe >= 14:
            score += 6

    # Shareholding conviction
    inst_total = fii + dii
    if promoter >= 50 and inst_total >= 20:
        score += 6
        reasons.append(
            f"Strong governance alignment: {promoter:.1f}% promoter stake with {inst_total:.1f}% FII/DII backing."
        )
    elif inst_total >= 35:
        score += 4

    return _clamp(score), reasons


def compute_technical_score(stock: dict[str, Any]) -> tuple[float, list[str]]:
    """Evaluate trend alignment (50/200 DMA), RSI momentum, 52W positioning, and volume (0-100)."""
    reasons: list[str] = []
    score = 50.0

    cmp = float(stock.get("cmp", 100.0))
    dma_50 = float(stock.get("dma_50", cmp))
    dma_200 = float(stock.get("dma_200", cmp))
    high_52w = max(float(stock.get("high_52w", cmp)), cmp)
    low_52w = min(float(stock.get("low_52w", cmp)), cmp)
    rsi = float(stock.get("rsi_14", 55.0))
    volume_ratio = float(stock.get("volume_ratio", 1.0))

    if cmp > dma_50 and dma_50 > dma_200:
        score += 20
        reasons.append(
            f"Bullish technical structure: CMP (₹{cmp:,.1f}) trades above 50-DMA (₹{dma_50:,.1f}) and 200-DMA (₹{dma_200:,.1f})."
        )
    elif cmp > dma_200:
        score += 10
        reasons.append(f"Long-term uptrend intact above 200-DMA (₹{dma_200:,.1f}).")
    elif cmp < dma_50 and cmp < dma_200:
        score -= 15
        reasons.append(f"Bearish trend below both 50-DMA (₹{dma_50:,.1f}) and 200-DMA (₹{dma_200:,.1f}).")

    # RSI-14 momentum
    if 48 <= rsi <= 68:
        score += 14
        reasons.append(f"Healthy bullish momentum with RSI-14 at {rsi:.1f}.")
    elif 35 <= rsi < 48:
        score += 4
    elif rsi > 76:
        score -= 8
        reasons.append(f"Short-term overbought zone (RSI-14 at {rsi:.1f}); pullback possible.")
    elif rsi < 32:
        score += 2
        reasons.append(f"Oversold RSI-14 at {rsi:.1f}; watch for trend reversal confirmation.")

    # 52W range strength
    span = max(high_52w - low_52w, 1.0)
    range_pos = (cmp - low_52w) / span
    if 0.65 <= range_pos <= 0.95:
        score += 10
    elif range_pos < 0.25:
        score -= 8

    if volume_ratio >= 1.25:
        score += 6

    return _clamp(score), reasons


def compute_growth_score(stock: dict[str, Any]) -> tuple[float, list[str]]:
    """Evaluate top-line revenue growth, earnings expansion, and PEG ratio (0-100)."""
    reasons: list[str] = []
    score = 45.0

    exchange = str(stock.get("exchange", "NSE")).upper()
    sector = str(stock.get("sector", "")).lower()
    if exchange == "MCX" or "commodit" in sector:
        cmp = float(stock.get("cmp", 100.0))
        dma_50 = max(float(stock.get("dma_50", cmp)), 1.0)
        dma_200 = max(float(stock.get("dma_200", cmp)), 1.0)
        trend_pct = ((cmp - dma_200) / dma_200) * 100.0
        short_pct = ((cmp - dma_50) / dma_50) * 100.0
        score = 55.0 + min(25.0, max(-20.0, trend_pct * 1.1 + short_pct * 0.6))
        if trend_pct >= 8:
            reasons.append(f"Strong multi-month commodity uptrend (+{trend_pct:.1f}% above 200-DMA).")
        elif trend_pct <= -8:
            reasons.append(f"Bearish macro cycle ({trend_pct:.1f}% below 200-DMA).")
        return _clamp(score), reasons

    rev_g = float(stock.get("revenue_growth_yoy", 10.0))
    prof_g = float(stock.get("profit_growth_yoy", 10.0))
    pe = float(stock.get("pe_ratio", 25.0))

    if rev_g >= 20:
        score += 22
        reasons.append(f"Strong top-line expansion with {rev_g:.1f}% YoY revenue growth.")
    elif rev_g >= 12:
        score += 14
    elif rev_g < 5:
        score -= 10
        reasons.append(f"Modest revenue momentum ({rev_g:.1f}% YoY).")

    if prof_g >= 25:
        score += 24
        reasons.append(f"Robust bottom-line acceleration at {prof_g:.1f}% YoY PAT growth.")
    elif prof_g >= 14:
        score += 15
    elif prof_g < 5:
        score -= 12
        reasons.append(f"Subdued earnings growth ({prof_g:.1f}% YoY).")

    if pe > 0 and prof_g > 5:
        peg = pe / prof_g
        if peg <= 1.2:
            score += 10
            reasons.append(f"Favorable PEG ratio of {peg:.2f}x supports growth-at-reasonable-price.")
        elif peg > 2.8:
            score -= 6

    return _clamp(score), reasons


def compute_risk_score(stock: dict[str, Any]) -> tuple[float, str, list[str]]:
    """Compute Risk Score (0-100, where HIGHER = HIGHER RISK) and risk level."""
    reasons: list[str] = []
    risk = 28.0

    debt_eq = float(stock.get("debt_to_equity", 0.3))
    beta = float(stock.get("beta", 1.0))
    pe = float(stock.get("pe_ratio", 25.0))
    cmp = float(stock.get("cmp", 100.0))
    high_52w = max(float(stock.get("high_52w", cmp)), cmp)
    mcap_cat = str(stock.get("market_cap_category", "Large Cap")).lower()
    sector = str(stock.get("sector", "")).lower()

    is_commodity = str(stock.get("exchange", "NSE")).upper() == "MCX" or "commodit" in sector
    is_financial = any(k in sector for k in ("bank", "finance", "nbfc", "insurance"))
    if not is_financial and not is_commodity:
        if debt_eq > 1.2:
            risk += 22
            reasons.append(f"Balance-sheet leverage risk (Debt/Equity {debt_eq:.2f}x).")
        elif debt_eq > 0.6:
            risk += 10
        elif debt_eq <= 0.15:
            risk -= 8

    if beta > 1.35:
        risk += 16
        reasons.append(f"High market beta ({beta:.2f}) implies sharper swings during volatility.")
    elif beta < 0.85:
        risk -= 6

    if not is_commodity and (pe > 55 or pe <= 0):
        risk += 14
        reasons.append(f"Valuation compression risk at {pe:.1f}x PE.")

    drawdown = ((high_52w - cmp) / high_52w) * 100.0 if high_52w > 0 else 0.0
    if drawdown > 25:
        risk += 12
        reasons.append(f"Stock is {drawdown:.1f}% below its 52-week high, reflecting drawdown pressure.")

    if is_commodity:
        low_52w = max(float(stock.get("low_52w", cmp)), 1.0)
        swing_pct = ((high_52w - low_52w) / low_52w) * 100.0
        if swing_pct > 45:
            risk += 14
            reasons.append(f"High commodity volatility (52-week range {swing_pct:.0f}%).")
        else:
            risk += 4
    elif "small" in mcap_cat:
        risk += 12
    elif "mid" in mcap_cat:
        risk += 5
    else:
        risk -= 4

    risk_clamped = _clamp(risk)
    if risk_clamped < 32:
        level = "Low"
    elif risk_clamped < 52:
        level = "Moderate"
    elif risk_clamped < 70:
        level = "Elevated"
    else:
        level = "High"
    return risk_clamped, level, reasons


def score_stock(stock: dict[str, Any]) -> ScoreBreakdown:
    """Compute composite AI recommendation score (0-100) and rating for a stock."""
    fundamental_score, f_reasons = compute_fundamental_score(stock)
    technical_score, t_reasons = compute_technical_score(stock)
    growth_score, g_reasons = compute_growth_score(stock)
    risk_score, risk_level, r_reasons = compute_risk_score(stock)

    safety_score = 100.0 - risk_score
    final_score = _clamp(
        0.35 * fundamental_score
        + 0.25 * growth_score
        + 0.20 * technical_score
        + 0.20 * safety_score
    )

    if final_score >= 76:
        rating = "Strong Buy"
        signal = "BUY"
    elif final_score >= 63:
        rating = "Buy"
        signal = "BUY"
    elif final_score >= 47:
        rating = "Hold"
        signal = "HOLD"
    elif final_score >= 34:
        rating = "Reduce"
        signal = "SELL"
    else:
        rating = "Sell"
        signal = "SELL"

    combined_reasons: list[str] = []
    for item in f_reasons + g_reasons + t_reasons + r_reasons:
        if item not in combined_reasons:
            combined_reasons.append(item)
    if not combined_reasons:
        combined_reasons.append(
            f"Balanced quantitative profile with composite AI score of {final_score:.1f}/100 ({rating})."
        )

    return ScoreBreakdown(
        ticker=str(stock["ticker"]).upper(),
        fundamental_score=fundamental_score,
        technical_score=technical_score,
        growth_score=growth_score,
        risk_score=risk_score,
        final_score=final_score,
        rating=rating,
        signal=signal,
        risk_level=risk_level,
        reasons=combined_reasons[:6],
    )
