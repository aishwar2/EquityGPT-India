"""IPO evaluation and risk rating engine."""

from __future__ import annotations

from typing import Any


def evaluate_ipo(ipo: dict[str, Any]) -> dict[str, Any]:
    """Enrich an IPO record with GMP %, lot investment, and AI Risk Rating (Low/Medium/High Risk)."""
    upper_price = max(float(ipo["issue_price_max"]), 1.0)
    lot_size = int(ipo["lot_size"])
    gmp = float(ipo.get("gmp", 0.0))
    qib = float(ipo.get("qib_subscription", 0.0))
    total_sub = float(ipo.get("total_subscription", 0.0))
    note = str(ipo.get("fundamentals_note", "")).lower()

    gmp_pct = round((gmp / upper_price) * 100.0, 2)
    min_investment = round(upper_price * lot_size, 2)
    est_listing_price = round(upper_price + gmp, 2)

    risk_points = 50.0
    if gmp_pct >= 18.0:
        risk_points -= 18.0
    elif gmp_pct >= 8.0:
        risk_points -= 8.0
    elif gmp_pct < 4.0:
        risk_points += 14.0

    if qib >= 15.0 or total_sub >= 15.0:
        risk_points -= 15.0
    elif total_sub >= 3.0:
        risk_points -= 5.0
    elif ipo["status"] != "upcoming" and total_sub < 2.0:
        risk_points += 15.0

    if any(k in note for k in ("debt-free", "profitable", "duopoly", "margins", "sovereign", "roe")):
        risk_points -= 12.0
    if any(k in note for k in ("negative", "cash burn", "competition")):
        risk_points += 20.0

    if risk_points <= 34.0:
        ipo_rating = "Low Risk"
        ai_verdict = "Subscribe for Listing & Long-Term"
    elif risk_points <= 58.0:
        ipo_rating = "Medium Risk"
        ai_verdict = "Selective / Watch QIB Demand"
    else:
        ipo_rating = "High Risk"
        ai_verdict = "Avoid / High Valuation Volatility"

    enriched = dict(ipo)
    enriched.update(
        {
            "gmp_pct": gmp_pct,
            "min_investment": min_investment,
            "estimated_listing_price": est_listing_price,
            "ipo_rating": ipo_rating,
            "ai_verdict": ai_verdict,
        }
    )
    return enriched
