"""MarketMitra AI Conversational Advisor powered by Google Gemini, Ollama, and DB Quant RAG."""

from __future__ import annotations

import json
import os
import re
from contextlib import suppress
from typing import Any

import httpx

from app.core.cache import get_cache
from app.core.config import get_settings
from app.core.security import sanitize_text
from app.db.repository import MarketRepository
from app.services.ipo_engine import evaluate_ipo
from app.services.portfolio_engine import analyze_portfolio
from app.services.scoring_engine import score_stock

EDUCATIONAL_DISCLAIMER = "This is educational analysis and not financial advice."

COMMON_NAME_ALIASES: dict[str, str] = {
    "tata motors": "TATAMOTORS",
    "tatamotors": "TATAMOTORS",
    "reliance": "RELIANCE",
    "tcs": "TCS",
    "infosys": "INFY",
    "infy": "INFY",
    "hdfc bank": "HDFCBANK",
    "hdfcbank": "HDFCBANK",
    "icici bank": "ICICIBANK",
    "icicibank": "ICICIBANK",
    "sbi": "SBIN",
    "state bank": "SBIN",
    "hindustan aeronautics": "HAL",
    "hal": "HAL",
    "bharat electronics": "BEL",
    "bel": "BEL",
    "mazagon": "MAZDOCK",
    "mazdock": "MAZDOCK",
    "rvnl": "RVNL",
    "irctc": "IRCTC",
    "irfc": "IRFC",
    "titan": "TITAN",
    "sun pharma": "SUNPHARMA",
    "sunpharma": "SUNPHARMA",
    "itc": "ITC",
    "l&t": "LT",
    "larsen": "LT",
    "bajaj finance": "BAJFINANCE",
    "bharti airtel": "BHARTIARTL",
    "airtel": "BHARTIARTL",
    "coal india": "COALINDIA",
    "ntpc": "NTPC",
    "trent": "TRENT",
    "kpit": "KPITTECH",
    "zomato": "ZOMATO",
    "eternal": "ZOMATO",
    "maruti": "MARUTI",
    "asian paints": "ASIANPAINT",
    "power grid": "POWERGRID",
    "wipro": "WIPRO",
    "hcl tech": "HCLTECH",
    "tech mahindra": "TECHM",
    "adani": "ADANIENT",
    "suzlon": "SUZLON",
    "bhel": "BHEL",
    "bharat heavy electricals": "BHEL",
    "mtar": "MTARTECH",
    "mtar technologies": "MTARTECH",
    "tata power": "TATAPOWER",
    "tatapower": "TATAPOWER",
    "hcc": "HCC",
    "walchandnagar": "WALCHANNAG",
}

NON_TICKER_WORDS = {
    "AI", "IPO", "IPOS", "NSE", "BSE", "MCX", "PE", "ROE", "ROCE", "GMP", "RSI", "DMA",
    "EMA", "ETF", "VS", "OR", "AND", "FOR", "THE", "BUY", "SELL", "HOLD", "INR", "USD",
    "NIFTY", "SENSEX", "VIX", "GDP", "RBI", "SEBI", "TOP", "BEST", "UNDER", "WITH",
    "SHOULD", "COMPARE", "MY", "IS", "IN", "ON", "AT", "TO", "OF", "WHAT", "WHICH",
}


class AIAdvisorService:
    """Natural-language Indian equity advisor grounded in live DB metrics, portfolio P&L, IPOs, and news."""

    def __init__(self, repo: MarketRepository) -> None:
        self.repo = repo

    def _extract_matching_stocks(
        self,
        query: str,
        all_stocks: list[dict[str, Any]],
        history: list[dict[str, str]] | None = None,
    ) -> list[dict[str, Any]]:
        """Identify stocks explicitly mentioned in query (or recent conversation turns)."""
        def _scan_text(text: str) -> list[str]:
            lowered = text.lower()
            tickers: list[str] = []
            for alias, ticker in COMMON_NAME_ALIASES.items():
                if re.search(rf"\b{re.escape(alias)}\b", lowered) and ticker not in tickers:
                    tickers.append(ticker)
            for stock in all_stocks:
                t = stock["ticker"].upper()
                if re.search(rf"\b{re.escape(t.lower())}\b", lowered) and t not in tickers:
                    tickers.append(t)
            return tickers

        found_tickers = _scan_text(query)
        if not found_tickers and history:
            for turn in reversed(history[-4:]):
                prev_matches = _scan_text(str(turn.get("content", "")))
                if prev_matches:
                    found_tickers = prev_matches
                    break

        by_ticker = {s["ticker"].upper(): s for s in all_stocks}
        return [by_ticker[t] for t in found_tickers if t in by_ticker]

    async def _maybe_resolve_live_tickers(self, raw_message: str, all_stocks: list[dict[str, Any]]) -> None:
        """Attempt live resolution for explicit unknown NSE/BSE/MCX ticker symbols outside tests."""
        if os.getenv("PYTEST_CURRENT_TEST"):
            return
        known = {s["ticker"].upper() for s in all_stocks}
        candidates = [
            tok
            for tok in re.findall(r"\b[A-Z]{3,14}\b", raw_message)
            if tok not in NON_TICKER_WORDS and tok not in known and tok.lower() not in COMMON_NAME_ALIASES
        ]
        if not candidates:
            return
        from app.services.live_market_sync import LiveMarketSyncService

        sync_service = LiveMarketSyncService(self.repo)
        for sym in candidates[:2]:
            with suppress(Exception):
                await sync_service.resolve_and_sync_instrument(sym)

    def _build_grounded_context(
        self,
        query: str,
        user_id: int | None = None,
        history: list[dict[str, str]] | None = None,
        include_portfolio_context: bool = True,
    ) -> dict[str, Any]:
        all_stocks = self.repo.list_stocks(limit=120)
        matched = self._extract_matching_stocks(query, all_stocks, history=history)
        lowered = query.lower()

        # Theme & quantitative intent screening
        theme_stocks: list[dict[str, Any]] = []
        theme_title: str | None = None
        price_match = re.search(r"under\s*(?:₹|rs\.?|inr)?\s*(\d+)", lowered)
        max_price = float(price_match.group(1)) if price_match else None

        def matches_stock_terms(stock: dict[str, Any], terms: tuple[str, ...]) -> bool:
            searchable = " ".join(
                str(stock.get(field, ""))
                for field in ("ticker", "name", "sector", "industry", "themes", "description")
            ).lower()
            return any(
                bool(re.search(r"(^|[\W_])ai($|[\W_])", searchable)) if term == "ai" else term in searchable
                for term in terms
            )

        penny_query = bool(re.search(r"\bpenny(?:\s|-)?stocks?\b|\bpenny share\b", lowered))
        mover_query = any(
            term in lowered
            for term in (
                "hot stock",
                "hot stocks",
                "top gainer",
                "market mover",
                "recent mover",
                "recent market",
                "breakout",
                "relative strength",
                "outperforming",
            )
        ) or ("market" in lowered and bool(re.search(r"\badvant\w*\b", lowered)))

        requested_themes: list[tuple[str, tuple[str, ...]]] = []
        if any(term in lowered for term in ("textile", "textline", "fabric", "cotton", "yarn")):
            requested_themes.append(("Textile Stocks", ("textile", "fabric", "cotton", "yarn")))
        if any(term in lowered for term in ("apparel", "garment")):
            requested_themes.append(("Apparel Stocks", ("apparel", "garment")))
        if any(
            term in lowered
            for term in ("semiconductor", "chip stock", "chip stocks", "chipstock", "chipmaker", "silicon")
        ):
            requested_themes.append(
                ("Semiconductor & Chip Stocks", ("semiconductor", "chip", "silicon", "wafer", "fab"))
            )
        if re.search(r"\b(ai|artificial intelligence|machine learning)\b", lowered):
            requested_themes.append(
                ("AI & Artificial Intelligence Stocks", ("ai", "artificial intelligence", "machine learning"))
            )

        if penny_query:
            theme_stocks = [
                s
                for s in all_stocks
                if float(s.get("cmp", 0)) <= 50
                and float(s.get("market_cap_cr", 0) or 0) >= 1500
                and float(s.get("debt_to_equity", 0) or 0) < 0.6
                and float(s.get("eps", 0) or 0) > 0
            ]
            theme_title = "High-Risk Penny Stock Watchlist (Under ₹50)"
        elif mover_query:
            theme_stocks = [
                s
                for s in all_stocks
                if float(s.get("day_change_pct", 0)) > 0
                and float(s.get("volume_ratio", 0)) >= 1.15
                and float(s.get("cmp", 0)) >= float(s.get("dma_50", s.get("cmp", 0)))
            ]
            theme_title = "Recent Market Movers & Relative-Strength Leaders"
        elif requested_themes:
            theme_title = " + ".join(title for title, _ in requested_themes)
            terms = tuple(term for _, group in requested_themes for term in group)
            theme_stocks = [s for s in all_stocks if matches_stock_terms(s, terms)]
        elif any(term in lowered for term in ("growth stock", "growth stocks", "growth leader")):
            theme_stocks = [
                s
                for s in all_stocks
                if float(s.get("revenue_growth_yoy", 0)) >= 15
                or float(s.get("profit_growth_yoy", 0)) >= 20
            ]
            theme_title = "Growth Leaders"
        elif any(term in lowered for term in ("value stock", "value stocks", "undervalued")):
            theme_stocks = [
                s
                for s in all_stocks
                if 0 < float(s.get("pe_ratio", 0)) <= 26 and float(s.get("roe", 0)) >= 13
            ]
            theme_title = "Quality Value Screen"
        elif any(term in lowered for term in ("momentum stock", "momentum stocks", "momentum leaders")):
            theme_stocks = [
                s
                for s in all_stocks
                if float(s.get("cmp", 0)) >= float(s.get("dma_50", 0))
                and float(s.get("rsi_14", 50)) >= 54
            ]
            theme_title = "Technical Momentum Leaders"
        elif max_price is not None:
            theme_stocks = [s for s in all_stocks if float(s["cmp"]) <= max_price]
            theme_title = f"Top NSE Stocks Under ₹{max_price:.0f}"
        elif any(k in lowered for k in ("nuclear", "atomic", "uranium", "npcil", "smr", "thorium")):
            theme_stocks = [
                s
                for s in all_stocks
                if "nuclear" in str(s.get("themes", "")).lower()
                or "nuclear" in str(s.get("sector", "")).lower()
                or "nuclear" in str(s.get("description", "")).lower()
                or str(s.get("ticker", "")).upper() in {"NTPC", "BHEL", "MTARTECH", "LT", "TATAPOWER", "HCC", "WALCHANNAG"}
            ]
            theme_title = "Indian Nuclear Power & Reactor Equipment Stocks"
        elif any(k in lowered for k in ("defence", "defense", "aerospace")):
            theme_stocks = [
                s for s in all_stocks if "defence" in s["sector"].lower() or "defence" in s["themes"].lower()
            ]
            theme_title = "Indian Defence & Aerospace Basket"
        elif any(k in lowered for k in ("railway", "railways", "rail")):
            theme_stocks = [
                s for s in all_stocks if "railway" in s["sector"].lower() or "railways" in s["themes"].lower()
            ]
            theme_title = "Indian Railways & Infra Basket"
        elif any(k in lowered for k in ("it ", "software", "tech")):
            theme_stocks = [s for s in all_stocks if "information technology" in s["sector"].lower()]
            theme_title = "Indian IT & Digital Services Basket"
        elif any(k in lowered for k in ("bank", "banking", "finance", "nbfc")):
            theme_stocks = [
                s for s in all_stocks if any(w in s["sector"].lower() for w in ("bank", "financial"))
            ]
            theme_title = "Indian Banking & NBFC Basket"
        elif any(k in lowered for k in ("pharma", "health", "medicine")):
            theme_stocks = [s for s in all_stocks if "pharma" in s["sector"].lower() or "health" in s["sector"].lower()]
            theme_title = "Healthcare & Pharma Basket"
        elif any(k in lowered for k in ("auto", "ev ", "electric vehicle", "mobility")):
            theme_stocks = [s for s in all_stocks if "auto" in s["sector"].lower()]
            theme_title = "Automobile & EV Mobility Basket"
        elif any(k in lowered for k in ("energy", "power", "solar", "green", "oil")):
            theme_stocks = [
                s for s in all_stocks if any(w in s["sector"].lower() for w in ("energy", "power", "oil"))
            ]
            theme_title = "Energy, Power & Renewables Basket"
        elif any(k in lowered for k in ("fmcg", "consumer", "retail")):
            theme_stocks = [
                s for s in all_stocks if any(w in s["sector"].lower() for w in ("fmcg", "consumer", "retail"))
            ]
            theme_title = "FMCG & Consumer Retail Basket"
        elif any(k in lowered for k in ("dividend", "passive income")):
            theme_stocks = sorted(all_stocks, key=lambda s: float(s["dividend_yield"]), reverse=True)[:6]
            theme_title = "High Dividend Yield NSE Leaders"
        elif any(k in lowered for k in ("safe", "low risk", "conservative", "defensive")):
            theme_stocks = [s for s in all_stocks if score_stock(s).risk_score <= 45]
            theme_title = "Low-Risk Defensive Leaders"
        elif any(
            term in lowered
            for term in (
                "stock recommendation",
                "stock recommendations",
                "stock ideas",
                "best stocks",
                "recommend stocks",
                "top stocks",
                "what should i buy",
            )
        ):
            theme_stocks = sorted(
                all_stocks,
                key=lambda stock: score_stock(stock).final_score,
                reverse=True,
            )[:6]
            theme_title = "Top AI-Scored Indian Stock Ideas"
        elif any(k in lowered for k in ("sell", "avoid", "overvalued", "risky", "weak")):
            theme_stocks = sorted(all_stocks, key=lambda s: score_stock(s).final_score)[:6]
            theme_title = "Cautious / Weak Quant Signals"

        focus_stocks = matched if matched else theme_stocks
        if not focus_stocks:
            if not theme_title:
                scored_all = sorted(all_stocks, key=lambda s: score_stock(s).final_score, reverse=True)
                focus_stocks = scored_all[:6]
        else:
            reverse_sort = not any(k in lowered for k in ("sell", "avoid", "overvalued", "risky", "weak"))
            if mover_query:
                focus_stocks = sorted(
                    focus_stocks,
                    key=lambda s: (
                        score_stock(s).final_score,
                        float(s.get("volume_ratio", 0)),
                        float(s.get("day_change_pct", 0)),
                    ),
                    reverse=True,
                )[:6]
            else:
                focus_stocks = sorted(
                    focus_stocks,
                    key=lambda s: score_stock(s).final_score,
                    reverse=reverse_sort,
                )[:6]

        scored_focus = [{"stock": s, "score": score_stock(s).to_dict()} for s in focus_stocks]
        top_gainers = sorted(all_stocks, key=lambda s: float(s["day_change_pct"]), reverse=True)[:4]
        top_losers = sorted(all_stocks, key=lambda s: float(s["day_change_pct"]))[:4]

        ipos = [evaluate_ipo(i) for i in self.repo.list_ipos()]
        news = self.repo.list_news(limit=6)
        indices = get_cache().get_json("live:indices") or []
        advances = sum(1 for s in all_stocks if float(s["day_change_pct"]) >= 0)

        risk_profile = "moderate" if include_portfolio_context else "not provided"
        portfolio_summary = ""
        portfolio_analysis: dict[str, Any] | None = None
        portfolio_data: dict[str, Any] | None = None
        if user_id is not None and include_portfolio_context:
            user = self.repo.get_user_by_id(user_id)
            if user:
                risk_profile = str(user.get("risk_profile") or "moderate")
            with suppress(Exception):
                portfolio = self.repo.get_or_create_default_portfolio(user_id)
                raw_holdings = self.repo.get_portfolio_holdings(portfolio["id"])
                if raw_holdings:
                    stock_lookup = {s["ticker"].upper(): s for s in all_stocks}
                    pa = analyze_portfolio(raw_holdings, stock_lookup)
                    pa["portfolio_name"] = portfolio["name"]
                    portfolio_analysis = pa
                    holdings = pa.get("holdings") or []
                    if holdings:
                        portfolio_data = {
                            "portfolio_name": pa["portfolio_name"],
                            "current_value": pa["current_value"],
                            "total_invested": pa["total_invested"],
                            "total_pnl": pa["total_pnl"],
                            "total_pnl_pct": pa["total_pnl_pct"],
                            "day_pnl": pa["day_pnl"],
                            "day_pnl_pct": pa["day_pnl_pct"],
                            "risk_score": pa["risk_score"],
                            "risk_level": pa["risk_level"],
                            "diversification_score": pa["diversification_score"],
                            "risk_profile": risk_profile,
                            "holdings": [
                                {
                                    key: holding.get(key)
                                    for key in (
                                        "ticker", "name", "sector", "quantity", "buy_price", "cmp",
                                        "current_value", "pnl", "pnl_pct", "day_pnl", "day_pnl_pct",
                                        "weight_pct", "beta",
                                    )
                                }
                                for holding in holdings
                            ],
                            "sector_allocation": pa.get("sector_allocation") or [],
                        }
                        h_lines = ", ".join(
                            f"{h['ticker']} ({h['quantity']} qty @ ₹{h['buy_price']:.2f}, CMP ₹{h['cmp']:.2f}, "
                            f"value ₹{h['current_value']:,.0f}, weight {h.get('weight_pct', 0):.2f}%, "
                            f"unrealized P&L ₹{h['pnl']:+,.0f} ({h['pnl_pct']:+.2f}%), "
                            f"1D {h.get('day_pnl_pct', 0.0):+.2f}%, {h['ai_rating']})"
                            for h in holdings[:12]
                        )
                        sectors = ", ".join(
                            f"{sector['sector']} {sector['weight_pct']:.2f}%"
                            for sector in (pa.get("sector_allocation") or [])[:8]
                        )
                        beta_holdings = [
                            h for h in holdings if isinstance(h.get("beta"), (int, float))
                        ]
                        beta_weight = sum(float(h.get("current_value", 0)) for h in beta_holdings)
                        portfolio_beta = (
                            sum(
                                float(h.get("beta", 0)) * float(h.get("current_value", 0))
                                for h in beta_holdings
                            ) / beta_weight
                            if beta_weight > 0 else None
                        )
                        beta_text = f"{portfolio_beta:.2f}" if portfolio_beta is not None else "unavailable"
                        portfolio_summary = (
                            f"User Portfolio '{pa['portfolio_name']}': Value ₹{pa['current_value']:,.0f} "
                            f"(Invested ₹{pa['total_invested']:,.0f}), Today P&L ₹{pa['day_pnl']:+,.0f} ({pa['day_pnl_pct']:+.2f}%), "
                            f"Total P&L ₹{pa['total_pnl']:+,.0f} ({pa['total_pnl_pct']:+.2f}%), "
                            f"Diversification {pa['diversification_score']}/100, Risk {pa['risk_level']} ({pa['risk_score']}/100), "
                            f"weighted beta {beta_text}. "
                            f"Sectors: {sectors or 'unavailable'}. Holdings: {h_lines}."
                        )

        return {
            "matched": matched,
            "scored_focus": scored_focus,
            "max_price": max_price,
            "theme_title": theme_title,
            "ipos": ipos,
            "news": news,
            "indices": indices,
            "breadth": {"advances": advances, "declines": max(len(all_stocks) - advances, 0)},
            "top_gainers": top_gainers,
            "top_losers": top_losers,
            "risk_profile": risk_profile,
            "portfolio_summary": portfolio_summary,
            "portfolio_analysis": portfolio_analysis,
            "portfolio_data": portfolio_data,
            "portfolio_context_enabled": include_portfolio_context,
        }

    def _deterministic_response(self, query: str, ctx: dict[str, Any]) -> str:
        lowered = query.lower()
        scored_focus: list[dict[str, Any]] = ctx["scored_focus"]
        ipos: list[dict[str, Any]] = ctx["ipos"]
        news: list[dict[str, Any]] = ctx["news"]
        pa: dict[str, Any] | None = ctx.get("portfolio_analysis")

        # 1. Comparison query (e.g., "Compare TCS vs Infosys")
        if ("compare" in lowered or " vs " in lowered) and len(scored_focus) >= 2:
            a, b = scored_focus[0], scored_focus[1]
            sa, sb = a["stock"], b["stock"]
            sca, scb = a["score"], b["score"]
            winner = sa["ticker"] if sca["final_score"] >= scb["final_score"] else sb["ticker"]
            lines = [
                f"### Side-by-Side Comparison: {sa['ticker']} vs {sb['ticker']}",
                "",
                f"| Metric | {sa['ticker']} | {sb['ticker']} |",
                "|---|---:|---:|",
                f"| CMP (₹) | ₹{sa['cmp']:,.2f} | ₹{sb['cmp']:,.2f} |",
                f"| PE Ratio | {sa['pe_ratio']:.1f}x | {sb['pe_ratio']:.1f}x |",
                f"| ROE (%) | {sa['roe']:.1f}% | {sb['roe']:.1f}% |",
                f"| ROCE (%) | {sa['roce']:.1f}% | {sb['roce']:.1f}% |",
                f"| Debt/Equity | {sa['debt_to_equity']:.2f}x | {sb['debt_to_equity']:.2f}x |",
                f"| RSI-14 | {sa['rsi_14']:.1f} | {sb['rsi_14']:.1f} |",
                f"| Revenue Growth YoY | {sa['revenue_growth_yoy']:.1f}% | {sb['revenue_growth_yoy']:.1f}% |",
                f"| Profit Growth YoY | {sa['profit_growth_yoy']:.1f}% | {sb['profit_growth_yoy']:.1f}% |",
                f"| Dividend Yield | {sa['dividend_yield']:.2f}% | {sb['dividend_yield']:.2f}% |",
                f"| **AI Score & Rating** | **{sca['final_score']}/100 ({sca['rating']})** | **{scb['final_score']}/100 ({scb['rating']})** |",
                "",
                f"**Quant Takeaway:** Based on our multi-factor model (35% Fundamentals, 25% Growth, 20% Technicals, 20% Safety), **{winner}** holds the higher composite score.",
            ]
            return "\n".join(lines)

        # 2. Portfolio diagnostics query
        if any(k in lowered for k in ("portfolio", "my holdings", "rebalance", "my profit", "my loss")) and pa:
            holdings = pa.get("holdings") or []
            if holdings:
                top_h = sorted(holdings, key=lambda h: float(h["pnl_pct"]), reverse=True)[0]
                lines = [
                    f"### Portfolio Diagnostics — {pa['portfolio_name']}",
                    "",
                    f"- **Current Value:** ₹{pa['current_value']:,.2f} (Invested: ₹{pa['total_invested']:,.2f})",
                    f"- **Today's Gain / Loss:** ₹{pa['day_pnl']:+,.2f} ({pa['day_pnl_pct']:+.2f}%)",
                    f"- **Overall Gain / Loss:** ₹{pa['total_pnl']:+,.2f} ({pa['total_pnl_pct']:+.2f}%)",
                    f"- **Diversification & Risk:** {pa['diversification_score']:.1f}/100 · {pa['risk_level']} Risk ({pa['risk_score']:.1f}/100)",
                    f"- **Best Performer:** {top_h['ticker']} ({top_h['pnl_pct']:+.2f}%, AI Rating: {top_h['ai_rating']})",
                ]
                for alert in (pa.get("overexposure_alerts") or [])[:2]:
                    lines.append(f"- **Risk Alert:** {alert}")
                for sug in (pa.get("suggestions") or [])[:2]:
                    lines.append(f"- **AI Suggestion:** {sug}")
                return "\n".join(lines)

        # 3. IPO focused query
        if "ipo" in lowered:
            open_or_up = [i for i in ipos if i["status"] in {"open", "upcoming"}][:4]
            lines = ["### Active & Upcoming Indian IPO Snapshot", ""]
            for i in open_or_up:
                lines.append(
                    f"- **{i['company']} ({i['symbol']})** [{i['status'].upper()}] — Price: ₹{i['issue_price_min']:.0f}–₹{i['issue_price_max']:.0f}, "
                    f"GMP: ₹{i['gmp']:.0f} (+{i['gmp_pct']:.1f}%), Sub: {i['total_subscription']:.1f}x, "
                    f"Allotment: {i.get('allotment_chance', 'Medium')}, **Verdict: {i.get('should_apply', i['ipo_rating'])}** ({i['ai_verdict']})."
                )
            return "\n".join(lines)

        # 4. Single stock deep-dive (e.g., "Should I buy Tata Motors?")
        if len(ctx["matched"]) == 1:
            entry = scored_focus[0]
            s = entry["stock"]
            sc = entry["score"]
            reasons_md = "\n".join(f"- {r}" for r in sc["reasons"])
            related_news = [n for n in news if s["ticker"] in n["related_tickers"]]
            news_line = (
                f"\n\n**Latest News Signal:** {related_news[0]['title']} (*{related_news[0]['sentiment']}* — {related_news[0]['ai_summary']})"
                if related_news
                else ""
            )
            return (
                f"### {s['name']} ({s['ticker']}) — AI Verdict: **{sc['rating']}** ({sc['final_score']}/100)\n\n"
                f"- **CMP:** ₹{s['cmp']:,.2f} ({s['day_change_pct']:+.2f}%) | **52W Range:** ₹{s['low_52w']:,.0f} – ₹{s['high_52w']:,.0f}\n"
                f"- **Valuation & Quality:** PE {s['pe_ratio']:.1f}x (Sector {s['sector_pe']:.1f}x) | ROE {s['roe']:.1f}% | ROCE {s['roce']:.1f}% | Debt/Eq {s['debt_to_equity']:.2f}x\n"
                f"- **Technicals:** RSI-14 {s['rsi_14']:.1f} · 50-DMA ₹{s['dma_50']:,.1f} · 200-DMA ₹{s['dma_200']:,.1f}\n"
                f"- **Factor Breakdown:** Fundamental {sc['fundamental_score']}/100 · Growth {sc['growth_score']}/100 · Technical {sc['technical_score']}/100 · Risk {sc['risk_score']}/100 ({sc['risk_level']} Risk)\n\n"
                f"**Key Drivers:**\n{reasons_md}{news_line}"
            )

        # 5. Theme / Basket / Price filter response (nuclear, under ₹500, defence, railways, top picks)
        if ctx.get("theme_title") and not scored_focus:
            if "Penny" in str(ctx["theme_title"]):
                return (
                    f"### {ctx['theme_title']}\n\n"
                    "No available stock passes the verified CMP (≤ ₹50), market-cap (≥ ₹1,500 Cr), "
                    "debt/equity (< 0.6), and positive-EPS screen. TTM PAT, promoter pledge, and "
                    "ASM/GSM surveillance data are unavailable, so no name can be called fully vetted. "
                    "Treat penny stocks as speculative and keep any portfolio exposure within the requested 3% cap."
                )
            return (
                f"### {ctx['theme_title']}\n\n"
                "I could not find a matching stock in the currently verified MarketMitra dataset, "
                "so I will not invent picks. Try a broader theme or refresh the market universe."
            )

        header = (
            f"### {ctx['theme_title']}"
            if ctx.get("theme_title")
            else (
                f"### Top NSE Stocks Under ₹{ctx['max_price']:.0f}"
                if ctx["max_price"] is not None
                else "### MarketMitra AI Quantitative Basket"
            )
        )
        lines = [
            header,
            "",
            "| Ticker | CMP | 1D % | PE | ROE | PAT Growth | AI Verdict |",
            "|---|---:|---:|---:|---:|---:|---|",
        ]
        if "Penny" in header:
            lines.extend(
                [
                    "",
                    "> **High risk:** Low share price does not mean a stock is cheap. These names can have weak liquidity, high volatility, and elevated balance-sheet or governance risk; treat this as a research watchlist, not a buy list.",
                    "> TTM PAT, promoter pledge, and ASM/GSM surveillance fields are unavailable in the verified snapshot; these checks remain unverified.",
                    "",
                ]
            )
        for entry in scored_focus:
            s = entry["stock"]
            sc = entry["score"]
            lines.append(
                f"| **{s['ticker']}** | ₹{s['cmp']:,.2f} | {s['day_change_pct']:+.2f}% | "
                f"{s['pe_ratio']:.1f}x | {s['roe']:.1f}% | {s['profit_growth_yoy']:.1f}% | "
                f"**{sc['rating']}** ({sc['final_score']}/100) |"
            )
        lines.append("")
        lines.append("### Why These Rank")
        for entry in scored_focus:
            s = entry["stock"]
            sc = entry["score"]
            reasons = "; ".join(sc.get("reasons", [])[:2]) or "Composite fundamentals, growth, technical, and risk factors."
            lines.append(
                f"- **{s['ticker']} ({s['name']})** — {reasons} "
                f"*(Fundamental {sc['fundamental_score']}/100 · Growth {sc['growth_score']}/100 · "
                f"Technical {sc['technical_score']}/100 · Risk {sc['risk_score']}/100, {sc['risk_level']} risk)*"
            )
        if ctx["portfolio_summary"]:
            lines.extend(["", f"*{ctx['portfolio_summary']}*"])
        return "\n".join(lines)

    def _build_quant_analysis(
        self,
        query: str,
        ctx: dict[str, Any],
        reply: str,
        deep_quant: bool = False,
    ) -> dict[str, Any]:
        title_match = re.search(r"(?m)^#{1,3}\s+(.+)$", reply)
        title = title_match.group(1).strip() if title_match else "Quantitative Market Analysis"
        summary = ""
        for line in reply.splitlines():
            candidate = line.strip()
            if (
                not candidate
                or candidate.startswith(("#", "|", ">", "- ", "* "))
                or EDUCATIONAL_DISCLAIMER.lower() in candidate.lower()
            ):
                continue
            summary = re.sub(r"[*`]", "", candidate)[:360]
            break
        if not summary:
            summary = "Analysis uses available verified market data and clearly marks any unavailable inputs."

        portfolio = ctx.get("portfolio_analysis") if ctx.get("portfolio_context_enabled") else None
        holdings = portfolio.get("holdings", []) if portfolio else []
        sectors = portfolio.get("sector_allocation", []) if portfolio else []
        focus = [entry["stock"] for entry in ctx.get("scored_focus", [])]
        metrics: list[dict[str, str]] = []
        if portfolio:
            metrics.append({
                "label": "Portfolio Value",
                "value": f"₹{float(portfolio.get('current_value', 0)):,.0f}",
                "detail": f"Invested ₹{float(portfolio.get('total_invested', 0)):,.0f}",
                "tone": "neutral",
            })
            pnl = float(portfolio.get("total_pnl", 0))
            metrics.append({
                "label": "Unrealized P&L",
                "value": f"{'+' if pnl >= 0 else '-'}₹{abs(pnl):,.0f}",
                "detail": f"{float(portfolio.get('total_pnl_pct', 0)):+.2f}% overall",
                "tone": "positive" if pnl >= 0 else "negative",
            })
            top_holding = max(holdings, key=lambda item: float(item.get("weight_pct", 0)), default=None)
            if top_holding:
                weight = float(top_holding.get("weight_pct", 0))
                metrics.append({
                    "label": "Largest Position",
                    "value": f"{weight:.1f}% · {top_holding['ticker']}",
                    "detail": f"{float(top_holding.get('quantity', 0)):g} shares · 25% stock limit",
                    "tone": "negative" if weight > 25 else "neutral",
                })
            else:
                metrics.append({
                    "label": "Portfolio Risk",
                    "value": f"{float(portfolio.get('risk_score', 0)):.0f}/100",
                    "detail": f"{portfolio.get('risk_level', 'Unknown')} · {float(portfolio.get('diversification_score', 0)):.0f}/100 diversified",
                    "tone": "neutral",
                })
        else:
            breadth = ctx.get("breadth", {})
            metrics.append({
                "label": "Market Breadth",
                "value": f"{int(breadth.get('advances', 0))} up · {int(breadth.get('declines', 0))} down",
                "detail": "Tracked equities in the current snapshot",
                "tone": "neutral",
            })
            top_stock = focus[0] if focus else (ctx.get("top_gainers") or [None])[0]
            if top_stock:
                metrics.append({
                    "label": "Reference Price",
                    "value": f"₹{float(top_stock.get('cmp', 0)):,.2f}",
                    "detail": f"{top_stock.get('ticker', 'Stock')} · P/E {float(top_stock.get('pe_ratio', 0)):.1f}x",
                    "tone": "neutral",
                })
            metrics.append({
                "label": "Quant Coverage",
                "value": f"{len(focus)} stocks",
                "detail": "Verified market dataset; no portfolio metrics used",
                "tone": "neutral",
            })

        while len(metrics) < 3:
            metrics.append({
                "label": "Data Coverage",
                "value": "Limited",
                "detail": "No verified metric was available for this field",
                "tone": "neutral",
            })

        insights: list[str] = []
        for line in reply.splitlines():
            match = re.match(r"^\s*[-*]\s+(.+)$", line)
            if match:
                text = re.sub(r"[*`]", "", match.group(1)).strip()
                if text and text not in insights:
                    insights.append(text[:300])
            if len(insights) == 3:
                break
        if portfolio and holdings:
            top_holding = max(holdings, key=lambda item: float(item.get("weight_pct", 0)))
            if len(insights) < 3:
                insights.append(
                    f"{top_holding['ticker']} is {float(top_holding.get('weight_pct', 0)):.1f}% of the portfolio; "
                    "check the 25% single-stock threshold before adding."
                )
            if sectors and len(insights) < 3:
                top_sector = max(sectors, key=lambda item: float(item.get("weight_pct", 0)))
                insights.append(
                    f"{top_sector['sector']} is {float(top_sector.get('weight_pct', 0)):.1f}% of portfolio value; "
                    "35% is the sector concentration reference."
                )
        fallback_insights = [
            f"Reference set includes {len(focus)} screened stocks from the verified dataset.",
            f"Current snapshot breadth: {ctx.get('breadth', {}).get('advances', 0)} advances and {ctx.get('breadth', {}).get('declines', 0)} declines.",
            "Treat unavailable data as unknown; verify market, pledge, and surveillance fields before acting.",
        ]
        for fallback in fallback_insights:
            if len(insights) >= 3:
                break
            if fallback not in insights:
                insights.append(fallback)

        focus_tickers = [str(stock["ticker"]) for stock in focus[:4]]
        follow_ups: list[str] = []
        if len(focus_tickers) >= 2:
            follow_ups.append(f"Compare {focus_tickers[0]} vs {focus_tickers[1]}")
        if focus_tickers:
            follow_ups.append(f"Review risks and valuation for {focus_tickers[0]}")
        if portfolio:
            follow_ups.append("Audit my portfolio concentration and drawdown risk")
        elif "ipo" in query.lower():
            follow_ups.append("Compare active IPO subscription and valuation data")
        else:
            follow_ups.append("How does this fit my portfolio?")
        follow_ups = list(dict.fromkeys(follow_ups))[:3]
        for fallback in (
            "Review current sector and concentration risks",
            "Check valuation and downside scenarios",
            "Explore current market catalysts",
        ):
            if len(follow_ups) >= 3:
                break
            follow_ups.append(fallback)

        quant_checks: list[str] = []
        if deep_quant:
            if portfolio and holdings:
                top_holding = max(holdings, key=lambda item: float(item.get("weight_pct", 0)))
                weight = float(top_holding.get("weight_pct", 0))
                quant_checks.append(
                    f"Single-stock weight: {top_holding['ticker']} {weight:.2f}% "
                    f"{'exceeds' if weight > 25 else 'is within'} the 25% reference."
                )
                if sectors:
                    top_sector = max(sectors, key=lambda item: float(item.get("weight_pct", 0)))
                    sector_weight = float(top_sector.get("weight_pct", 0))
                    quant_checks.append(
                        f"Sector weight: {top_sector['sector']} {sector_weight:.2f}% "
                        f"{'exceeds' if sector_weight > 35 else 'is within'} the 35% reference."
                    )
                if "penny" in query.lower():
                    penny_value = sum(
                        float(item.get("current_value", 0))
                        for item in holdings
                        if float(item.get("cmp", 0)) <= 50
                    )
                    penny_weight = (
                        penny_value / float(portfolio.get("current_value", 0)) * 100
                        if float(portfolio.get("current_value", 0)) > 0 else 0
                    )
                    quant_checks.append(
                        f"Existing sub-₹50 positions: {penny_weight:.2f}% of portfolio; 3% is the requested cap."
                    )
                beta_rows = [
                    item for item in holdings
                    if isinstance(item.get("beta"), (int, float))
                ]
                beta_weight = sum(float(item.get("current_value", 0)) for item in beta_rows)
                if beta_weight > 0 and len(quant_checks) < 5:
                    beta_value = sum(
                        float(item.get("beta", 0)) * float(item.get("current_value", 0))
                        for item in beta_rows
                    ) / beta_weight
                    quant_checks.append(f"Value-weighted beta from available holdings: {beta_value:.2f}.")
            else:
                quant_checks.append("Portfolio context is off or no synced holdings are available; no user-specific exposure calculated.")
            if "penny" in query.lower():
                quant_checks.append("TTM PAT, promoter pledge, and ASM/GSM surveillance flags are not available in the verified snapshot; this screen is not fully vetted.")
            if not quant_checks:
                quant_checks.append("Only quantitative fields in the current verified market snapshot were used.")

        return {
            "title": title[:120],
            "summary": summary,
            "metrics": metrics[:3],
            "insights": insights[:3],
            "follow_ups": follow_ups,
            "quant_checks": quant_checks[:5],
        }

    def _build_system_prompt(self, ctx: dict[str, Any], deep_quant: bool = False) -> str:
        stock_snippets = [
            (
                f"{e['stock']['ticker']} ({e['stock']['name']}, {e['stock']['sector']}): "
                f"CMP=₹{e['stock']['cmp']}, 1D={e['stock']['day_change_pct']:+.2f}%, "
                f"52W=₹{e['stock']['low_52w']}-₹{e['stock']['high_52w']}, "
                f"PE={e['stock']['pe_ratio']}x (Sector {e['stock']['sector_pe']}x), "
                f"ROE={e['stock']['roe']}%, ROCE={e['stock']['roce']}%, D/E={e['stock']['debt_to_equity']}, "
                f"RevGrowth={e['stock']['revenue_growth_yoy']}%, PATGrowth={e['stock']['profit_growth_yoy']}%, "
                f"DivYield={e['stock']['dividend_yield']}%, RSI14={e['stock']['rsi_14']}, "
                f"DMA50=₹{e['stock']['dma_50']}, DMA200=₹{e['stock']['dma_200']}, "
                f"Promoter={e['stock']['promoter_holding']}%, FII={e['stock']['fii_holding']}%, "
                f"AIScore={e['score']['final_score']}/100 ({e['score']['rating']}, Risk={e['score']['risk_level']}) | "
                f"Drivers: {'; '.join(e['score']['reasons'][:3])}"
            )
            for e in ctx["scored_focus"]
        ]
        ipo_snippets = [
            (
                f"{i['company']} ({i['symbol']}, {i['status'].upper()}): Price=₹{i['issue_price_min']}-₹{i['issue_price_max']}, "
                f"Lot={i['lot_size']} (₹{i.get('lot_price', i['min_investment']):.0f}), GMP=₹{i['gmp']} ({i['gmp_pct']:+.1f}%), "
                f"Sub={i['total_subscription']}x, Allotment={i.get('allotment_chance', 'Medium')}, "
                f"Verdict={i.get('should_apply', i['ipo_rating'])} ({i['ai_verdict']})"
            )
            for i in ctx["ipos"][:5]
        ]
        index_snippets = [
            f"{idx['name']}: {idx['value']} ({idx['change']:+.2f} / {idx['change_pct']:+.2f}%)"
            for idx in ctx.get("indices", [])
        ]
        news_snippets = [
            f"[{n['sentiment']}] {n['title']} ({n['related_tickers']}) — {n['ai_summary']}"
            for n in ctx["news"][:4]
        ]
        movers_summary = (
            "Top Gainers: "
            + ", ".join(f"{s['ticker']} ({s['day_change_pct']:+.2f}%)" for s in ctx["top_gainers"])
            + " | Top Losers: "
            + ", ".join(f"{s['ticker']} ({s['day_change_pct']:+.2f}%)" for s in ctx["top_losers"])
        )

        sections = [
            (
                "You are MarketMitra AI, an institutional-grade Indian equity research advisor specializing in NSE, BSE, MCX, and IPO markets. "
                f"The user's risk profile is '{ctx.get('risk_profile', 'moderate')}'.\n"
                "Rules:\n"
                "1. Ground every price, ratio, return, and IPO GMP strictly in the verified live market snapshot below — never invent numbers.\n"
                "2. Only recommend or name companies present in FOCUSED STOCKS & QUANT FACTORS; if a requested theme has no matches, say the verified dataset has no matches instead of substituting unrelated names.\n"
                "3. Cross-reference held positions first when portfolio data is present: state the exact held quantity, average buy, unrealized P&L, and weight when relevant. Flag any proposed addition that would exceed 25% single-stock or 35% sector exposure.\n"
                "4. For penny-stock screens, require CMP <= ₹50, market cap >= ₹1,500 Cr, debt/equity < 0.6, and positive EPS in the verified data. Label the screen speculative. TTM PAT, promoter pledge, and ASM/GSM surveillance fields are not in this data source; explicitly mark those checks unverified and never claim a stock is fully vetted or cleared.\n"
                "5. Keep penny-stock exposure at or below 3% of portfolio value and flag existing sub-₹50 positions when portfolio data is present.\n"
                "6. For tax questions, explain the requested Indian FY26 assumptions (LTCG 12.5% above ₹1.25L after 12 months; STCG 20%) as general context, caveat eligibility/current rules, and recommend a tax professional for decisions.\n"
                "7. For IPOs, distinguish live GMP/subscription fields from allotment estimates and explain QIB/NII/Retail allotment uncertainty.\n"
                "8. Provide high-signal analysis: risk-profile fit, valuation vs sector, growth, technical trend, and downside risks. Separate observed metrics from estimates and never promise returns.\n"
                "9. Do not reveal private chain-of-thought. If detailed quant checks are requested, give concise, verifiable calculation notes and the inputs used.\n"
                "10. Use clean markdown headings/bullets and Indian Rupee (₹) notation.\n"
                f"11. End every reply with: '{EDUCATIONAL_DISCLAIMER}'\n"
            ),
            f"MARKET PULSE:\n{' | '.join(index_snippets) if index_snippets else 'Snapshot active'} | Breadth: {ctx['breadth']['advances']} Advancing / {ctx['breadth']['declines']} Declining\n{movers_summary}",
            "FOCUSED STOCKS & QUANT FACTORS:\n" + "\n".join(stock_snippets),
            "ACTIVE & UPCOMING IPOS:\n" + ("\n".join(ipo_snippets) if ipo_snippets else "None"),
            "RECENT MARKET NEWS:\n" + ("\n".join(news_snippets) if news_snippets else "None"),
        ]
        if ctx.get("theme_title"):
            sections.append(
                f"REQUESTED SCREEN: {ctx['theme_title']}. "
                + (
                    "No verified stock matches are available in the current dataset."
                    if not stock_snippets
                    else "Candidates above are the only verified matches; compare their factor scores and risks."
                )
            )
        if ctx["portfolio_summary"]:
            sections.append(
                "USER PORTFOLIO (LIVE SNAPSHOT):\n"
                + json.dumps(ctx.get("portfolio_data") or {}, ensure_ascii=False, separators=(",", ":"))
                + f"\nSummary: {ctx['portfolio_summary']}"
            )
        elif not ctx.get("portfolio_context_enabled", True):
            sections.append("PORTFOLIO CONTEXT: Disabled by user. Do not infer or claim access to the user's holdings or portfolio metrics.")
        if deep_quant:
            sections.append(
                "QUANT CHECK MODE: Add a short 'Quant Checks' section with only verifiable calculations and sourced inputs. "
                "Do not provide private chain-of-thought or unsupported stress-test precision."
            )
        return "\n\n".join(sections)

    async def _try_gemini(
        self,
        query: str,
        ctx: dict[str, Any],
        history: list[dict[str, str]] | None = None,
        deep_quant: bool = False,
    ) -> tuple[str | None, str]:
        settings = get_settings()
        if not settings.gemini_api_key:
            return None, "grounded-quant-rag"

        system_prompt = self._build_system_prompt(ctx, deep_quant=deep_quant)
        contents: list[dict[str, Any]] = []
        if history:
            for turn in history[-6:]:
                content = sanitize_text(str(turn.get("content", "")), max_length=800)
                if not content:
                    continue
                role = "model" if turn.get("role") == "assistant" else "user"
                contents.append({"role": role, "parts": [{"text": content}]})
        contents.append({"role": "user", "parts": [{"text": query}]})

        payload = {
            "systemInstruction": {"parts": [{"text": system_prompt}]},
            "contents": contents,
            "generationConfig": {
                "temperature": 0.25,
                "maxOutputTokens": 1200,
            },
        }
        headers = {
            "Content-Type": "application/json",
            "x-goog-api-key": settings.gemini_api_key,
        }

        candidate_models = list(
            dict.fromkeys([settings.gemini_model, "gemini-3.5-flash-lite", "gemini-3-flash-preview"])
        )
        try:
            async with httpx.AsyncClient(timeout=settings.gemini_timeout_seconds) as client:
                for gem_model in candidate_models:
                    if not gem_model:
                        continue
                    url = f"https://generativelanguage.googleapis.com/v1beta/models/{gem_model}:generateContent"
                    resp = await client.post(url, json=payload, headers=headers)
                    if resp.status_code != 200:
                        continue
                    data = resp.json()
                    parts = (
                        ((data.get("candidates") or [{}])[0].get("content") or {}).get("parts") or []
                    )
                    text = "\n".join(str(p.get("text", "")) for p in parts if p.get("text")).strip()
                    if text:
                        return text, f"gemini:{gem_model}"
        except Exception:
            pass
        return None, "grounded-quant-rag"

    async def _try_ollama(
        self,
        query: str,
        model_name: str,
        ctx: dict[str, Any],
        history: list[dict[str, str]] | None = None,
        deep_quant: bool = False,
    ) -> tuple[str | None, str]:
        settings = get_settings()
        system_prompt = self._build_system_prompt(ctx, deep_quant=deep_quant)
        messages: list[dict[str, str]] = [{"role": "system", "content": system_prompt}]
        if history:
            for turn in history[-4:]:
                content = sanitize_text(str(turn.get("content", "")), max_length=600)
                if content:
                    role = "assistant" if turn.get("role") == "assistant" else "user"
                    messages.append({"role": role, "content": content})
        messages.append({"role": "user", "content": query})

        payload = {
            "model": model_name,
            "messages": messages,
            "stream": False,
            "options": {"temperature": 0.25},
        }

        try:
            async with httpx.AsyncClient(timeout=settings.ollama_timeout_seconds) as client:
                resp = await client.post(f"{settings.ollama_base_url}/api/chat", json=payload)
                if resp.status_code == 200:
                    data = resp.json()
                    content = (data.get("message") or {}).get("content", "").strip()
                    if content:
                        return content, f"ollama:{model_name}"
        except Exception:
            pass
        return None, "grounded-quant-rag"

    async def ask(
        self,
        message: str,
        model: str | None = None,
        user_id: int | None = None,
        history: list[dict[str, str]] | None = None,
        include_portfolio_context: bool = True,
        deep_quant: bool = False,
    ) -> dict[str, Any]:
        """Answer a natural-language stock/portfolio/IPO question with Gemini/Ollama + DB grounding."""
        clean_query = sanitize_text(message, max_length=1000)
        if not clean_query:
            raise ValueError("Chat message cannot be empty.")

        settings = get_settings()
        valid_models = {"gemini", "llama3.2", "qwen2.5"}
        if model in valid_models:
            chosen_model = model
        elif settings.gemini_api_key:
            chosen_model = "gemini"
        else:
            chosen_model = settings.ollama_default_model

        all_stocks = self.repo.list_stocks(limit=120)
        await self._maybe_resolve_live_tickers(message, all_stocks)
        ctx = self._build_grounded_context(
            clean_query,
            user_id=user_id,
            history=history,
            include_portfolio_context=include_portfolio_context,
        )

        ai_text: str | None = None
        engine_used = "grounded-quant-rag"

        if chosen_model == "gemini":
            ai_text, engine_used = await self._try_gemini(
                clean_query, ctx, history=history, deep_quant=deep_quant
            )
            if not ai_text:
                ai_text, engine_used = await self._try_ollama(
                    clean_query, settings.ollama_default_model, ctx, history=history, deep_quant=deep_quant
                )
        else:
            ai_text, engine_used = await self._try_ollama(
                clean_query, chosen_model, ctx, history=history, deep_quant=deep_quant
            )
            if not ai_text and settings.gemini_api_key:
                ai_text, engine_used = await self._try_gemini(
                    clean_query, ctx, history=history, deep_quant=deep_quant
                )

        if not ai_text:
            ai_text = self._deterministic_response(clean_query, ctx)

        if EDUCATIONAL_DISCLAIMER.lower() not in ai_text.lower():
            ai_text = f"{ai_text}\n\n> ⚠️ **Disclaimer:** {EDUCATIONAL_DISCLAIMER}"

        return {
            "reply": ai_text,
            "model": chosen_model,
            "engine": engine_used,
            "disclaimer": EDUCATIONAL_DISCLAIMER,
            "referenced_tickers": [e["stock"]["ticker"] for e in ctx["scored_focus"]],
            "quant_analysis": self._build_quant_analysis(
                clean_query, ctx, ai_text, deep_quant=deep_quant
            ),
        }
