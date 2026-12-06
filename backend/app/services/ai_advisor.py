"""MarketMitra AI Conversational Advisor powered by Ollama (Llama 3.2 / Qwen 2.5) + DB RAG."""

from __future__ import annotations

import re
from typing import Any

import httpx

from app.core.config import get_settings
from app.core.security import sanitize_text
from app.db.repository import MarketRepository
from app.services.ipo_engine import evaluate_ipo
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
}


class AIAdvisorService:
    """Natural-language Indian equity advisor grounded in database metrics, IPOs, and news."""

    def __init__(self, repo: MarketRepository) -> None:
        self.repo = repo

    def _extract_matching_stocks(self, query: str, all_stocks: list[dict[str, Any]]) -> list[dict[str, Any]]:
        lowered = query.lower()
        found_tickers: list[str] = []

        for alias, ticker in COMMON_NAME_ALIASES.items():
            if re.search(rf"\b{re.escape(alias)}\b", lowered) and ticker not in found_tickers:
                found_tickers.append(ticker)

        for stock in all_stocks:
            t = stock["ticker"].upper()
            if re.search(rf"\b{re.escape(t.lower())}\b", lowered) and t not in found_tickers:
                found_tickers.append(t)

        by_ticker = {s["ticker"].upper(): s for s in all_stocks}
        return [by_ticker[t] for t in found_tickers if t in by_ticker]

    def _build_grounded_context(self, query: str, user_id: int | None = None) -> dict[str, Any]:
        all_stocks = self.repo.list_stocks(limit=100)
        matched = self._extract_matching_stocks(query, all_stocks)
        lowered = query.lower()

        # Theme / Price filters
        theme_stocks: list[dict[str, Any]] = []
        price_match = re.search(r"under\s*(?:₹|rs\.?|inr)?\s*(\d+)", lowered)
        max_price = float(price_match.group(1)) if price_match else None

        if max_price is not None:
            theme_stocks = [s for s in all_stocks if float(s["cmp"]) <= max_price]
        elif any(k in lowered for k in ("defence", "defense", "aerospace")):
            theme_stocks = [
                s for s in all_stocks if "defence" in s["sector"].lower() or "defence" in s["themes"].lower()
            ]
        elif any(k in lowered for k in ("railway", "railways", "rail")):
            theme_stocks = [
                s for s in all_stocks if "railway" in s["sector"].lower() or "railways" in s["themes"].lower()
            ]
        elif any(k in lowered for k in ("it ", "software", "tech")):
            theme_stocks = [s for s in all_stocks if "information technology" in s["sector"].lower()]
        elif any(k in lowered for k in ("bank", "banking", "finance")):
            theme_stocks = [s for s in all_stocks if "banking" in s["sector"].lower()]
        elif any(k in lowered for k in ("dividend", "passive income")):
            theme_stocks = sorted(all_stocks, key=lambda s: float(s["dividend_yield"]), reverse=True)[:5]

        focus_stocks = matched if matched else theme_stocks
        if not focus_stocks:
            scored_all = sorted(all_stocks, key=lambda s: score_stock(s).final_score, reverse=True)
            focus_stocks = scored_all[:5]
        else:
            focus_stocks = sorted(focus_stocks, key=lambda s: score_stock(s).final_score, reverse=True)[:6]

        scored_focus = [
            {"stock": s, "score": score_stock(s).to_dict()} for s in focus_stocks
        ]
        ipos = [evaluate_ipo(i) for i in self.repo.list_ipos()]
        news = self.repo.list_news(limit=5)

        portfolio_summary = ""
        if user_id is not None:
            portfolio = self.repo.get_or_create_default_portfolio(user_id)
            holdings = self.repo.get_portfolio_holdings(portfolio["id"])
            if holdings:
                tickers = ", ".join(f"{h['ticker']} ({h['quantity']} qty @ ₹{h['buy_price']})" for h in holdings[:6])
                portfolio_summary = f"User portfolio holdings: {tickers}."

        return {
            "matched": matched,
            "scored_focus": scored_focus,
            "max_price": max_price,
            "ipos": ipos,
            "news": news,
            "portfolio_summary": portfolio_summary,
        }

    def _deterministic_response(self, query: str, ctx: dict[str, Any]) -> str:
        lowered = query.lower()
        scored_focus: list[dict[str, Any]] = ctx["scored_focus"]
        ipos: list[dict[str, Any]] = ctx["ipos"]
        news: list[dict[str, Any]] = ctx["news"]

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
                f"| Revenue Growth YoY | {sa['revenue_growth_yoy']:.1f}% | {sb['revenue_growth_yoy']:.1f}% |",
                f"| Profit Growth YoY | {sa['profit_growth_yoy']:.1f}% | {sb['profit_growth_yoy']:.1f}% |",
                f"| Dividend Yield | {sa['dividend_yield']:.2f}% | {sb['dividend_yield']:.2f}% |",
                f"| **AI Score & Rating** | **{sca['final_score']}/100 ({sca['rating']})** | **{scb['final_score']}/100 ({scb['rating']})** |",
                "",
                f"**Quant Takeaway:** Based on our multi-factor model (35% Fundamentals, 25% Growth, 20% Technicals, 20% Safety), **{winner}** holds the higher composite score.",
            ]
            return "\n".join(lines)

        # 2. IPO focused query
        if "ipo" in lowered:
            open_or_up = [i for i in ipos if i["status"] in {"open", "upcoming"}][:4]
            lines = ["### Active & Upcoming Indian IPO Snapshot", ""]
            for i in open_or_up:
                lines.append(
                    f"- **{i['company']} ({i['symbol']})** [{i['status'].upper()}] — Price: ₹{i['issue_price_min']:.0f}–₹{i['issue_price_max']:.0f}, "
                    f"GMP: ₹{i['gmp']:.0f} (+{i['gmp_pct']:.1f}%), Sub: {i['total_subscription']:.1f}x, "
                    f"**Rating: {i['ipo_rating']}** ({i['ai_verdict']})."
                )
            return "\n".join(lines)

        # 3. Single stock deep-dive (e.g., "Should I buy Tata Motors?")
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
                f"- **Factor Breakdown:** Fundamental {sc['fundamental_score']}/100 · Growth {sc['growth_score']}/100 · Technical {sc['technical_score']}/100 · Risk {sc['risk_score']}/100 ({sc['risk_level']} Risk)\n\n"
                f"**Key Drivers:**\n{reasons_md}{news_line}"
            )

        # 4. Theme / Basket / Price filter response (under ₹500, defence, railways, top picks)
        header = (
            f"### Top NSE Stocks Under ₹{ctx['max_price']:.0f}"
            if ctx["max_price"] is not None
            else "### MarketMitra AI Quantitative Basket"
        )
        lines = [header, ""]
        for entry in scored_focus:
            s = entry["stock"]
            sc = entry["score"]
            lines.append(
                f"- **{s['ticker']} ({s['name']})** — CMP ₹{s['cmp']:,.2f} | PE {s['pe_ratio']:.1f}x | "
                f"ROE {s['roe']:.1f}% | Growth {s['profit_growth_yoy']:.1f}% | "
                f"**AI Score: {sc['final_score']}/100 ({sc['rating']})**"
            )
        if ctx["portfolio_summary"]:
            lines.extend(["", f"*{ctx['portfolio_summary']}*"])
        return "\n".join(lines)

    async def _try_ollama(self, query: str, model_name: str, ctx: dict[str, Any]) -> tuple[str | None, str]:
        settings = get_settings()
        stock_snippets = [
            (
                f"{e['stock']['ticker']}: CMP=₹{e['stock']['cmp']}, PE={e['stock']['pe_ratio']}, "
                f"ROE={e['stock']['roe']}%, ROCE={e['stock']['roce']}%, D/E={e['stock']['debt_to_equity']}, "
                f"RevGrowth={e['stock']['revenue_growth_yoy']}%, PATGrowth={e['stock']['profit_growth_yoy']}%, "
                f"AIScore={e['score']['final_score']}/100 ({e['score']['rating']})"
            )
            for e in ctx["scored_focus"]
        ]
        ipo_snippets = [
            f"{i['company']} ({i['status']}): ₹{i['issue_price_min']}-{i['issue_price_max']}, GMP ₹{i['gmp']}, {i['ipo_rating']}"
            for i in ctx["ipos"][:4]
        ]

        system_prompt = (
            "You are MarketMitra AI, an institutional Indian equity research assistant for NSE/BSE stocks. "
            "Use ONLY the grounded database metrics provided below. Keep responses concise, structured with bullet points, "
            "include exact INR (₹) metrics, and end with: 'This is educational analysis and not financial advice.'\n\n"
            f"STOCKS DATA:\n" + "\n".join(stock_snippets) + "\n\n"
            f"IPO DATA:\n" + "\n".join(ipo_snippets) + "\n"
            + (f"\n{ctx['portfolio_summary']}\n" if ctx["portfolio_summary"] else "")
        )

        payload = {
            "model": model_name,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": query},
            ],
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
    ) -> dict[str, Any]:
        """Answer a natural language stock/portfolio/IPO question with DB grounding and mandatory disclaimer."""
        clean_query = sanitize_text(message, max_length=1000)
        if not clean_query:
            raise ValueError("Chat message cannot be empty.")

        settings = get_settings()
        chosen_model = model if model in {"llama3.2", "qwen2.5"} else settings.ollama_default_model
        ctx = self._build_grounded_context(clean_query, user_id=user_id)

        ai_text, engine_used = await self._try_ollama(clean_query, chosen_model, ctx)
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
