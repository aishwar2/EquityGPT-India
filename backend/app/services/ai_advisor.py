"""MarketMitra AI Conversational Advisor powered by Google Gemini, Ollama, and DB Quant RAG."""

from __future__ import annotations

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
    ) -> dict[str, Any]:
        all_stocks = self.repo.list_stocks(limit=120)
        matched = self._extract_matching_stocks(query, all_stocks, history=history)
        lowered = query.lower()

        # Theme & quantitative intent screening
        theme_stocks: list[dict[str, Any]] = []
        theme_title: str | None = None
        price_match = re.search(r"under\s*(?:₹|rs\.?|inr)?\s*(\d+)", lowered)
        max_price = float(price_match.group(1)) if price_match else None

        if max_price is not None:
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
        elif any(k in lowered for k in ("sell", "avoid", "overvalued", "risky", "weak")):
            theme_stocks = sorted(all_stocks, key=lambda s: score_stock(s).final_score)[:6]
            theme_title = "Cautious / Weak Quant Signals"

        focus_stocks = matched if matched else theme_stocks
        if not focus_stocks:
            scored_all = sorted(all_stocks, key=lambda s: score_stock(s).final_score, reverse=True)
            focus_stocks = scored_all[:6]
        else:
            reverse_sort = not any(k in lowered for k in ("sell", "avoid", "overvalued", "risky", "weak"))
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

        risk_profile = "moderate"
        portfolio_summary = ""
        portfolio_analysis: dict[str, Any] | None = None
        if user_id is not None:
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
                        h_lines = ", ".join(
                            f"{h['ticker']} ({h['quantity']} qty @ ₹{h['buy_price']:.1f}, CMP ₹{h['cmp']:.1f}, "
                            f"P&L {h['pnl_pct']:+.1f}%, 1D {h.get('day_pnl_pct', 0.0):+.1f}%, {h['ai_rating']})"
                            for h in holdings[:8]
                        )
                        portfolio_summary = (
                            f"User Portfolio '{pa['portfolio_name']}': Value ₹{pa['current_value']:,.0f} "
                            f"(Invested ₹{pa['total_invested']:,.0f}), Today P&L ₹{pa['day_pnl']:+,.0f} ({pa['day_pnl_pct']:+.2f}%), "
                            f"Total P&L ₹{pa['total_pnl']:+,.0f} ({pa['total_pnl_pct']:+.2f}%), "
                            f"Diversification {pa['diversification_score']}/100, Risk {pa['risk_level']}. "
                            f"Holdings: {h_lines}."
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
        for entry in scored_focus:
            s = entry["stock"]
            sc = entry["score"]
            lines.append(
                f"| **{s['ticker']}** | ₹{s['cmp']:,.2f} | {s['day_change_pct']:+.2f}% | "
                f"{s['pe_ratio']:.1f}x | {s['roe']:.1f}% | {s['profit_growth_yoy']:.1f}% | "
                f"**{sc['rating']}** ({sc['final_score']}/100) |"
            )
        lines.append("")
        lines.append("### Key Insights & Role in Theme")
        for entry in scored_focus:
            s = entry["stock"]
            sc = entry["score"]
            lines.append(
                f"- **{s['ticker']} ({s['name']})** — {s['description']} *(Risk: {sc['risk_level']}, Score: {sc['final_score']}/100)*"
            )
        if ctx["portfolio_summary"]:
            lines.extend(["", f"*{ctx['portfolio_summary']}*"])
        return "\n".join(lines)

    def _build_system_prompt(self, ctx: dict[str, Any]) -> str:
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
                "2. Provide deep, crisp, high-signal institutional reasoning: Verdict & Fit for Risk Profile, Valuation vs Sector Peers, Growth & Profitability, Technical Momentum (RSI-14 / 50-DMA / 200-DMA), and Key Downside Risks.\n"
                "3. Use clean markdown headings/bullets and Indian Rupee (₹) notation.\n"
                f"4. End every reply with: '{EDUCATIONAL_DISCLAIMER}'\n"
            ),
            f"MARKET PULSE:\n{' | '.join(index_snippets) if index_snippets else 'Snapshot active'} | Breadth: {ctx['breadth']['advances']} Advancing / {ctx['breadth']['declines']} Declining\n{movers_summary}",
            "FOCUSED STOCKS & QUANT FACTORS:\n" + "\n".join(stock_snippets),
            "ACTIVE & UPCOMING IPOS:\n" + ("\n".join(ipo_snippets) if ipo_snippets else "None"),
            "RECENT MARKET NEWS:\n" + ("\n".join(news_snippets) if news_snippets else "None"),
        ]
        if ctx["portfolio_summary"]:
            sections.append(f"USER PORTFOLIO:\n{ctx['portfolio_summary']}")
        return "\n\n".join(sections)

    async def _try_gemini(
        self,
        query: str,
        ctx: dict[str, Any],
        history: list[dict[str, str]] | None = None,
    ) -> tuple[str | None, str]:
        settings = get_settings()
        if not settings.gemini_api_key:
            return None, "grounded-quant-rag"

        system_prompt = self._build_system_prompt(ctx)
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
    ) -> tuple[str | None, str]:
        settings = get_settings()
        system_prompt = self._build_system_prompt(ctx)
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
        ctx = self._build_grounded_context(clean_query, user_id=user_id, history=history)

        ai_text: str | None = None
        engine_used = "grounded-quant-rag"

        if chosen_model == "gemini":
            ai_text, engine_used = await self._try_gemini(clean_query, ctx, history=history)
            if not ai_text:
                ai_text, engine_used = await self._try_ollama(
                    clean_query, settings.ollama_default_model, ctx, history=history
                )
        else:
            ai_text, engine_used = await self._try_ollama(
                clean_query, chosen_model, ctx, history=history
            )
            if not ai_text and settings.gemini_api_key:
                ai_text, engine_used = await self._try_gemini(clean_query, ctx, history=history)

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
        }
