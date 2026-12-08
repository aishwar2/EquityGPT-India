"""Live NSE/BSE market data & technical indicator sync engine via Yahoo Finance HTTP API."""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime
from typing import Any

import httpx

from app.core.cache import get_cache
from app.core.config import get_settings
from app.db.repository import MarketRepository
from app.services.news_engine import NewsEngine
from app.services.scoring_engine import score_stock

INDEX_SYMBOLS: list[tuple[str, str]] = [
    ("NIFTY 50", "^NSEI"),
    ("SENSEX", "^BSESN"),
    ("BANK NIFTY", "^NSEBANK"),
    ("INDIA VIX", "^INDIAVIX"),
]

EQUITY_ALIASES: dict[str, str] = {
    "ZOMATO": "ETERNAL",
    "MCDOWELL-N": "UNITDSPR",
    "TATAMOTORS-DVR": "TATAMOTORS",
}

MCX_COMMODITIES: dict[str, dict[str, Any]] = {
    "GOLD": {
        "yahoo": "GC=F",
        "name": "MCX Gold (10g Benchmark)",
        "unit": "per 10g",
        "factor": 10.0 / 31.1034768,
        "description": "MCX Gold futures benchmark tracked in INR per 10 grams via live COMEX Gold & USD/INR.",
    },
    "SILVER": {
        "yahoo": "SI=F",
        "name": "MCX Silver (1 kg Benchmark)",
        "unit": "per 1 kg",
        "factor": 1000.0 / 31.1034768,
        "description": "MCX Silver futures benchmark tracked in INR per kilogram via live COMEX Silver & USD/INR.",
    },
    "CRUDEOIL": {
        "yahoo": "CL=F",
        "name": "MCX Crude Oil (1 bbl Benchmark)",
        "unit": "per barrel",
        "factor": 1.0,
        "description": "MCX Crude Oil futures benchmark tracked in INR per barrel via live WTI Crude & USD/INR.",
    },
    "NATURALGAS": {
        "yahoo": "NG=F",
        "name": "MCX Natural Gas (1 MMBtu Benchmark)",
        "unit": "per MMBtu",
        "factor": 1.0,
        "description": "MCX Natural Gas futures benchmark tracked in INR per MMBtu via live Henry Hub & USD/INR.",
    },
    "COPPER": {
        "yahoo": "HG=F",
        "name": "MCX Copper (1 kg Benchmark)",
        "unit": "per 1 kg",
        "factor": 2.20462262,
        "description": "MCX Copper base-metal futures benchmark tracked in INR per kilogram via live COMEX Copper & USD/INR.",
    },
    "ALUMINIUM": {
        "yahoo": "ALI=F",
        "name": "MCX Aluminium (1 kg Benchmark)",
        "unit": "per 1 kg",
        "factor": 0.001,
        "description": "MCX Aluminium base-metal benchmark tracked in INR per kilogram via global Aluminium futures & USD/INR.",
    },
    "ZINC": {
        "yahoo": "ZNC=F",
        "name": "MCX Zinc (1 kg Benchmark)",
        "unit": "per 1 kg",
        "factor": 0.001,
        "description": "MCX Zinc base-metal benchmark tracked in INR per kilogram.",
    },
    "LEAD": {
        "yahoo": "PB=F",
        "name": "MCX Lead (1 kg Benchmark)",
        "unit": "per 1 kg",
        "factor": 0.001,
        "description": "MCX Lead base-metal benchmark tracked in INR per kilogram.",
    },
}

MCX_ALIASES: dict[str, str] = {
    "GOLDM": "GOLD",
    "GOLDGUINEA": "GOLD",
    "GOLDPETAL": "GOLD",
    "SILVERM": "SILVER",
    "SILVERMIC": "SILVER",
    "CRUDE": "CRUDEOIL",
    "CRUDEOILM": "CRUDEOIL",
    "NATGAS": "NATURALGAS",
    "NATGASMINI": "NATURALGAS",
    "ALUMINUM": "ALUMINIUM",
}

_YAHOO_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
}


def _safe_raw(mapping: dict[str, Any] | None, key: str, default: float = 0.0) -> float:
    if not mapping:
        return default
    val = mapping.get(key)
    if isinstance(val, dict):
        raw = val.get("raw")
        return float(raw) if raw is not None else default
    if isinstance(val, (int, float)):
        return float(val)
    return default


def to_yahoo_nse_symbol(ticker: str) -> str:
    """Convert an NSE/BSE ticker like RELIANCE or M&M into Yahoo Finance symbol."""
    clean = ticker.strip().upper()
    if clean.startswith("^") or clean.endswith(".NS") or clean.endswith(".BO") or clean.endswith("=F"):
        return clean
    return f"{clean}.NS"


def compute_sma(values: list[float], window: int) -> float:
    """Compute simple moving average over the trailing `window` non-empty points."""
    if not values:
        return 0.0
    slice_vals = values[-window:] if len(values) >= window else values
    return round(sum(slice_vals) / len(slice_vals), 2)


def compute_rsi_14(closes: list[float], period: int = 14) -> float:
    """Compute 14-period RSI from daily closing prices (returns 50.0 if insufficient history)."""
    if len(closes) <= period:
        return 50.0
    deltas = [closes[i] - closes[i - 1] for i in range(1, len(closes))]
    recent = deltas[-period:]
    gains = [d for d in recent if d > 0]
    losses = [-d for d in recent if d < 0]
    avg_gain = sum(gains) / period
    avg_loss = sum(losses) / period
    if avg_loss == 0:
        return 95.0 if avg_gain > 0 else 50.0
    rs = avg_gain / avg_loss
    rsi = 100.0 - (100.0 / (1.0 + rs))
    return round(max(1.0, min(99.0, rsi)), 1)


def parse_yahoo_chart(payload: dict[str, Any]) -> dict[str, Any]:
    """Parse Yahoo Finance v8 chart JSON into quote, 52W, DMA, RSI, and monthly history."""
    chart = payload.get("chart") or {}
    results = chart.get("result") or []
    if not results:
        raise ValueError("Empty Yahoo Finance chart response.")

    result = results[0]
    meta = result.get("meta") or {}
    timestamps = result.get("timestamp") or []
    quote = ((result.get("indicators") or {}).get("quote") or [{}])[0]

    raw_closes = quote.get("close") or []
    raw_highs = quote.get("high") or []
    raw_lows = quote.get("low") or []
    raw_vols = quote.get("volume") or []

    closes = [float(c) for c in raw_closes if c is not None]
    highs = [float(h) for h in raw_highs if h is not None]
    lows = [float(l) for l in raw_lows if l is not None]
    vols = [float(v) for v in raw_vols if v is not None and v > 0]

    cmp = float(meta.get("regularMarketPrice") or (closes[-1] if closes else 0.0))
    if cmp <= 0:
        raise ValueError("Invalid market price in Yahoo Finance payload.")

    prev_close = float(
        meta.get("regularMarketPreviousClose")
        or meta.get("previousClose")
        or (closes[-2] if len(closes) >= 2 else None)
        or meta.get("chartPreviousClose")
        or cmp
    )
    if prev_close <= 0:
        prev_close = cmp

    day_change_pct = round(((cmp - prev_close) / prev_close) * 100.0, 2)
    high_52w = round(float(meta.get("fiftyTwoWeekHigh") or (max(highs) if highs else cmp)), 2)
    low_52w = round(float(meta.get("fiftyTwoWeekLow") or (min(lows) if lows else cmp)), 2)

    dma_50 = compute_sma(closes, 50) or round(cmp, 2)
    dma_200 = compute_sma(closes, 200) or round(cmp, 2)
    rsi_14 = compute_rsi_14(closes, 14)

    if len(vols) >= 2:
        avg_vol = sum(vols[-21:-1]) / max(len(vols[-21:-1]), 1)
        volume_ratio = round(vols[-1] / avg_vol, 2) if avg_vol > 0 else 1.0
    else:
        volume_ratio = 1.0

    # Sample up to 12 monthly/evenly spaced points for interactive chart overlay
    history: list[dict[str, Any]] = []
    if timestamps and raw_closes:
        pairs = [
            (ts, float(cl))
            for ts, cl in zip(timestamps, raw_closes)
            if cl is not None
        ]
        if pairs:
            step = max(len(pairs) // 12, 1)
            sampled = pairs[::step][-12:]
            for ts, price in sampled:
                dt = datetime.fromtimestamp(int(ts), tz=UTC)
                history.append(
                    {
                        "month": dt.strftime("%b '%y"),
                        "price": round(price, 2),
                        "dma_50": dma_50,
                        "dma_200": dma_200,
                    }
                )

    return {
        "cmp": round(cmp, 2),
        "prev_close": round(prev_close, 2),
        "day_change_pct": day_change_pct,
        "high_52w": high_52w,
        "low_52w": low_52w,
        "dma_50": dma_50,
        "dma_200": dma_200,
        "rsi_14": rsi_14,
        "volume_ratio": volume_ratio,
        "history": history,
        "meta_name": str(meta.get("longName") or meta.get("shortName") or ""),
        "meta_exchange": str(meta.get("exchangeName") or ""),
        "meta_symbol": str(meta.get("symbol") or ""),
    }


class LiveMarketSyncService:
    """Synchronizes live NSE, BSE, and MCX quotes, fundamentals, indices, and RSS news."""

    def __init__(self, repo: MarketRepository) -> None:
        self.repo = repo

    @staticmethod
    def _new_client() -> httpx.AsyncClient:
        return httpx.AsyncClient(timeout=8.0, headers=_YAHOO_HEADERS, follow_redirects=True)

    async def _fetch_chart(self, symbol: str, client: httpx.AsyncClient) -> dict[str, Any]:
        base = get_settings().yahoo_finance_base_url.rstrip("/")
        url = f"{base}/{symbol}"
        resp = await client.get(url, params={"interval": "1d", "range": "1y"})
        if resp.status_code != 200:
            raise RuntimeError(f"Upstream HTTP {resp.status_code} for {symbol}")
        return parse_yahoo_chart(resp.json())

    async def _fetch_usdinr(self, client: httpx.AsyncClient) -> float:
        cache = get_cache()
        cached = cache.get_json("fx:usdinr")
        if isinstance(cached, dict) and cached.get("rate"):
            return float(cached["rate"])
        try:
            parsed = await self._fetch_chart("USDINR=X", client)
            rate = float(parsed["cmp"])
            if rate > 40:
                cache.set_json("fx:usdinr", {"rate": rate}, ttl_seconds=900)
                return rate
        except Exception:
            pass
        return 84.5

    async def _get_yahoo_crumb(self, client: httpx.AsyncClient) -> str | None:
        cache = get_cache()
        cached = cache.get_json("yahoo:crumb")
        if isinstance(cached, dict) and cached.get("crumb"):
            return str(cached["crumb"])
        try:
            await client.get("https://fc.yahoo.com")
            crumb_res = await client.get("https://query1.finance.yahoo.com/v1/test/getcrumb")
            if crumb_res.status_code == 200 and crumb_res.text and "{" not in crumb_res.text:
                crumb = crumb_res.text.strip()
                cache.set_json("yahoo:crumb", {"crumb": crumb}, ttl_seconds=900)
                return crumb
        except Exception:
            return None
        return None

    async def _fetch_quote_summary(self, yahoo_sym: str, client: httpx.AsyncClient) -> dict[str, Any]:
        crumb = await self._get_yahoo_crumb(client)
        if not crumb:
            return {}
        url = f"https://query1.finance.yahoo.com/v10/finance/quoteSummary/{yahoo_sym}"
        params = {
            "modules": "assetProfile,summaryDetail,defaultKeyStatistics,financialData,majorHoldersBreakdown,incomeStatementHistory",
            "crumb": crumb,
        }
        try:
            resp = await client.get(url, params=params)
            if resp.status_code != 200:
                return {}
            results = ((resp.json().get("quoteSummary") or {}).get("result") or [])
            return results[0] if results else {}
        except Exception:
            return {}

    async def _search_yahoo_candidates(
        self,
        query: str,
        exchange: str,
        client: httpx.AsyncClient,
    ) -> list[dict[str, str]]:
        """Search Yahoo Finance for NSE (.NS) and BSE (.BO) equities matching query."""
        try:
            resp = await client.get(
                "https://query1.finance.yahoo.com/v1/finance/search",
                params={"q": query, "quotesCount": 12, "newsCount": 0},
            )
            if resp.status_code != 200:
                return []
            quotes = resp.json().get("quotes") or []
        except Exception:
            return []

        matches: list[dict[str, str]] = []
        for q in quotes:
            sym = str(q.get("symbol") or "").upper()
            if not sym:
                continue
            is_nse = sym.endswith(".NS")
            is_bse = sym.endswith(".BO") and not sym.startswith("^") and "-" not in sym
            if exchange == "NSE" and not is_nse:
                continue
            if exchange == "BSE" and not is_bse:
                continue
            if exchange == "AUTO" and not (is_nse or is_bse):
                continue
            if not (is_nse or is_bse):
                continue
            exch_label = "NSE" if is_nse else "BSE"
            clean_ticker = sym[:-3]
            matches.append(
                {
                    "yahoo_symbol": sym,
                    "ticker": clean_ticker,
                    "exchange": exch_label,
                    "name": str(q.get("longname") or q.get("shortname") or clean_ticker),
                    "sector": str(q.get("sector") or "Indian Equities"),
                }
            )
        return matches

    async def search_universe(
        self,
        query: str,
        exchange: str = "ALL",
        limit: int = 15,
        client: httpx.AsyncClient | None = None,
    ) -> list[dict[str, Any]]:
        """Search across local DB, MCX commodities, and live NSE/BSE Yahoo Finance listings."""
        q_clean = (query or "").strip()
        exch = (exchange or "ALL").strip().upper()
        results: list[dict[str, Any]] = []
        seen: set[tuple[str, str]] = set()

        def _add(item: dict[str, Any]) -> None:
            key = (str(item["ticker"]).upper(), str(item["exchange"]).upper())
            if key in seen:
                return
            seen.add(key)
            results.append(item)

        # 1. Local DB matches
        for row in self.repo.list_stocks(search=q_clean or None, limit=limit):
            row_exch = str(row.get("exchange") or "NSE").upper()
            if exch in ("NSE", "BSE", "MCX") and row_exch != exch:
                continue
            _add(
                {
                    "ticker": row["ticker"],
                    "name": row["name"],
                    "exchange": row_exch,
                    "sector": row["sector"],
                    "cmp": row["cmp"],
                    "source": "tracked",
                }
            )

        # 2. MCX commodities
        if exch in ("ALL", "AUTO", "MCX"):
            q_upper = q_clean.upper()
            for sym, meta in MCX_COMMODITIES.items():
                if not q_upper or q_upper in sym or q_upper in meta["name"].upper():
                    _add(
                        {
                            "ticker": sym,
                            "name": meta["name"],
                            "exchange": "MCX",
                            "sector": "MCX Commodities",
                            "cmp": None,
                            "source": "mcx-live",
                        }
                    )

        # 3. Live NSE/BSE Yahoo search for any ticker/company across India
        if q_clean and exch in ("ALL", "AUTO", "NSE", "BSE") and len(results) < limit:
            owns_client = client is None
            http_client = client or self._new_client()
            try:
                yahoo_exch = "AUTO" if exch == "ALL" else exch
                for cand in await self._search_yahoo_candidates(q_clean, yahoo_exch, http_client):
                    _add(
                        {
                            "ticker": cand["ticker"],
                            "name": cand["name"],
                            "exchange": cand["exchange"],
                            "sector": cand["sector"],
                            "cmp": None,
                            "source": "live-discovery",
                        }
                    )
                    if len(results) >= limit:
                        break
            finally:
                if owns_client:
                    await http_client.aclose()

        return results[:limit]

    @staticmethod
    def _build_equity_profile(
        *,
        ticker: str,
        exchange: str,
        parsed: dict[str, Any],
        summary: dict[str, Any],
    ) -> tuple[dict[str, Any], list[dict[str, Any]]]:
        profile = summary.get("assetProfile") or {}
        detail = summary.get("summaryDetail") or {}
        key_stats = summary.get("defaultKeyStatistics") or {}
        fin_data = summary.get("financialData") or {}
        holders = summary.get("majorHoldersBreakdown") or {}

        cmp = float(parsed["cmp"])
        mcap_raw = _safe_raw(detail, "marketCap", 0.0)
        market_cap_cr = round(mcap_raw / 1e7, 2) if mcap_raw > 0 else 10000.0
        if market_cap_cr >= 20000:
            mcap_cat = "Large Cap"
        elif market_cap_cr >= 5000:
            mcap_cat = "Mid Cap"
        else:
            mcap_cat = "Small Cap"

        pe_ratio = round(_safe_raw(detail, "trailingPE", _safe_raw(detail, "forwardPE", 24.0)), 2)
        eps = round(_safe_raw(key_stats, "trailingEps", cmp / max(pe_ratio, 1.0)), 2)
        roe_raw = _safe_raw(fin_data, "returnOnEquity", 0.14)
        roe = round(roe_raw * 100.0 if abs(roe_raw) <= 3.0 else roe_raw, 2)
        roa_raw = _safe_raw(fin_data, "returnOnAssets", 0.08)
        roce = round(max(roe * 0.95, (roa_raw * 100.0 if abs(roa_raw) <= 2.0 else roa_raw) * 1.4), 2)

        de_raw = _safe_raw(fin_data, "debtToEquity", 30.0)
        debt_to_equity = round(de_raw / 100.0 if de_raw > 5.0 else de_raw, 2)

        rev_g_raw = _safe_raw(fin_data, "revenueGrowth", 0.12)
        rev_growth = round(rev_g_raw * 100.0 if abs(rev_g_raw) <= 3.0 else rev_g_raw, 2)
        earn_g_raw = _safe_raw(fin_data, "earningsGrowth", 0.14)
        profit_growth = round(earn_g_raw * 100.0 if abs(earn_g_raw) <= 3.0 else earn_g_raw, 2)

        div_raw = _safe_raw(detail, "dividendYield", _safe_raw(detail, "trailingAnnualDividendYield", 0.01))
        dividend_yield = round(div_raw * 100.0 if div_raw < 0.5 else div_raw, 2)
        beta = round(max(0.2, _safe_raw(detail, "beta", _safe_raw(key_stats, "beta", 1.0))), 2)

        insiders_raw = _safe_raw(holders, "insidersPercentHeld", 0.45)
        inst_raw = _safe_raw(holders, "institutionsPercentHeld", 0.25)
        promoter = round(insiders_raw * 100.0 if insiders_raw <= 1.0 else insiders_raw, 2)
        inst_total = round(inst_raw * 100.0 if inst_raw <= 1.0 else inst_raw, 2)
        fii = round(inst_total * 0.55, 2)
        dii = round(inst_total * 0.45, 2)

        sector = str(profile.get("sector") or "Indian Equities")
        industry = str(profile.get("industry") or sector)
        name = parsed.get("meta_name") or ticker
        desc = str(profile.get("longBusinessSummary") or f"{name} ({exchange}: {ticker}) live market profile.")

        # Build annual financials from Yahoo incomeStatementHistory (values in INR -> Crores)
        stmts = ((summary.get("incomeStatementHistory") or {}).get("incomeStatementHistory") or [])
        financials_rows: list[dict[str, Any]] = []
        for stmt in reversed(stmts[:4]):
            end_date = stmt.get("endDate") or {}
            fmt_date = str(end_date.get("fmt") or "")
            year_label = f"FY{fmt_date[2:4]}" if len(fmt_date) >= 4 and fmt_date[:2] == "20" else (fmt_date[:4] or "FY")
            rev = round(_safe_raw(stmt, "totalRevenue", 0.0) / 1e7, 2)
            op_inc = round(_safe_raw(stmt, "operatingIncome", _safe_raw(stmt, "ebit", rev * 0.16e7)) / 1e7, 2)
            net_inc = round(_safe_raw(stmt, "netIncome", 0.0) / 1e7, 2)
            opm = round((op_inc / rev) * 100.0, 2) if rev > 0 else 15.0
            if rev > 0 or net_inc != 0:
                financials_rows.append(
                    {
                        "fiscal_year": year_label,
                        "revenue_cr": rev,
                        "ebitda_cr": op_inc,
                        "net_profit_cr": net_inc,
                        "operating_margin_pct": opm,
                        "eps": eps,
                        "free_cash_flow_cr": round(net_inc * 0.82, 2),
                    }
                )

        stock_data = {
            "ticker": ticker,
            "name": name,
            "exchange": exchange,
            "sector": sector,
            "industry": industry,
            "market_cap_category": mcap_cat,
            "cmp": parsed["cmp"],
            "prev_close": parsed["prev_close"],
            "day_change_pct": parsed["day_change_pct"],
            "high_52w": parsed["high_52w"],
            "low_52w": parsed["low_52w"],
            "market_cap_cr": market_cap_cr,
            "pe_ratio": pe_ratio,
            "sector_pe": 24.0,
            "eps": eps,
            "roe": roe,
            "roce": roce,
            "debt_to_equity": debt_to_equity,
            "promoter_holding": promoter,
            "fii_holding": fii,
            "dii_holding": dii,
            "revenue_growth_yoy": rev_growth,
            "profit_growth_yoy": profit_growth,
            "dividend_yield": dividend_yield,
            "rsi_14": parsed["rsi_14"],
            "dma_50": parsed["dma_50"],
            "dma_200": parsed["dma_200"],
            "beta": beta,
            "volume_ratio": parsed["volume_ratio"],
            "themes": f"{exchange},{sector}",
            "description": desc[:500],
        }
        return stock_data, financials_rows

    async def resolve_and_sync_instrument(
        self,
        raw_symbol: str,
        exchange: str = "AUTO",
        client: httpx.AsyncClient | None = None,
    ) -> tuple[dict[str, Any], list[dict[str, Any]], list[dict[str, Any]]]:
        """Resolve any NSE, BSE, or MCX ticker/commodity live and persist/return full profile."""
        symbol = EQUITY_ALIASES.get(raw_symbol.strip().upper(), raw_symbol.strip().upper())
        exch = (exchange or "AUTO").strip().upper()

        owns_client = client is None
        http_client = client or self._new_client()
        try:
            # 1. MCX Commodity Futures
            mcx_key = MCX_ALIASES.get(symbol, symbol)
            if mcx_key in MCX_COMMODITIES and exch in ("AUTO", "MCX"):
                meta = MCX_COMMODITIES[mcx_key]
                parsed = await self._fetch_chart(meta["yahoo"], http_client)
                usdinr = await self._fetch_usdinr(http_client)
                scale = usdinr * float(meta["factor"])

                history = [
                    {
                        "month": h["month"],
                        "price": round(h["price"] * scale, 2),
                        "dma_50": round(parsed["dma_50"] * scale, 2),
                        "dma_200": round(parsed["dma_200"] * scale, 2),
                    }
                    for h in parsed.get("history", [])
                ]
                stock_data = {
                    "ticker": mcx_key,
                    "name": meta["name"],
                    "exchange": "MCX",
                    "sector": "MCX Commodities",
                    "industry": f"Commodity Futures ({meta['unit']})",
                    "market_cap_category": "MCX Futures",
                    "cmp": round(parsed["cmp"] * scale, 2),
                    "prev_close": round(parsed["prev_close"] * scale, 2),
                    "day_change_pct": parsed["day_change_pct"],
                    "high_52w": round(parsed["high_52w"] * scale, 2),
                    "low_52w": round(parsed["low_52w"] * scale, 2),
                    "market_cap_cr": 0.0,
                    "pe_ratio": 0.0,
                    "sector_pe": 24.0,
                    "eps": 0.0,
                    "roe": 0.0,
                    "roce": 0.0,
                    "debt_to_equity": 0.0,
                    "promoter_holding": 0.0,
                    "fii_holding": 0.0,
                    "dii_holding": 0.0,
                    "revenue_growth_yoy": 0.0,
                    "profit_growth_yoy": 0.0,
                    "dividend_yield": 0.0,
                    "rsi_14": parsed["rsi_14"],
                    "dma_50": round(parsed["dma_50"] * scale, 2),
                    "dma_200": round(parsed["dma_200"] * scale, 2),
                    "beta": 1.0,
                    "volume_ratio": parsed["volume_ratio"],
                    "themes": "MCX,Commodities,Futures",
                    "description": meta["description"],
                }
                saved = self.repo.upsert_stock_profile(stock_data)
                if history:
                    get_cache().set_json(f"live:history:{saved['ticker']}", history, ttl_seconds=900)
                return saved, [], history

            # 2. NSE & BSE Equities (including MCX.NS & BSE.NS listed companies)
            candidates: list[tuple[str, str, str]] = []
            if exch == "NSE":
                candidates.append((f"{symbol}.NS", symbol, "NSE"))
            elif exch == "BSE":
                candidates.append((f"{symbol}.BO", symbol, "BSE"))
            else:
                candidates.append((f"{symbol}.NS", symbol, "NSE"))
                candidates.append((f"{symbol}.BO", symbol, "BSE"))

            resolved_tuple: tuple[dict[str, Any], str, str, str] | None = None
            for yahoo_sym, clean_ticker, resolved_exch in candidates:
                try:
                    parsed = await self._fetch_chart(yahoo_sym, http_client)
                    resolved_tuple = (parsed, yahoo_sym, clean_ticker, resolved_exch)
                    break
                except Exception:
                    continue

            if resolved_tuple is None:
                search_exch = "AUTO" if exch == "MCX" else exch
                for cand in await self._search_yahoo_candidates(symbol, search_exch, http_client):
                    try:
                        parsed = await self._fetch_chart(cand["yahoo_symbol"], http_client)
                        resolved_tuple = (
                            parsed,
                            cand["yahoo_symbol"],
                            cand["ticker"],
                            cand["exchange"],
                        )
                        break
                    except Exception:
                        continue

            if resolved_tuple is None:
                raise LookupError(
                    f"Symbol '{raw_symbol}' was not found on {exch if exch != 'AUTO' else 'NSE, BSE, or MCX'}."
                )

            parsed, yahoo_sym, clean_ticker, resolved_exch = resolved_tuple
            summary = await self._fetch_quote_summary(yahoo_sym, http_client)
            stock_data, financials_rows = self._build_equity_profile(
                ticker=clean_ticker,
                exchange=resolved_exch,
                parsed=parsed,
                summary=summary,
            )

            existing = self.repo.get_stock_by_ticker(clean_ticker)
            if existing and exch != "AUTO" and str(existing.get("exchange", "NSE")).upper() != resolved_exch:
                # Preserve the seeded NSE row while returning live BSE pricing & history
                live_view = {
                    **existing,
                    "exchange": resolved_exch,
                    "cmp": stock_data["cmp"],
                    "prev_close": stock_data["prev_close"],
                    "day_change_pct": stock_data["day_change_pct"],
                    "high_52w": stock_data["high_52w"],
                    "low_52w": stock_data["low_52w"],
                    "dma_50": stock_data["dma_50"],
                    "dma_200": stock_data["dma_200"],
                    "rsi_14": stock_data["rsi_14"],
                    "volume_ratio": stock_data["volume_ratio"],
                }
                existing_fin = financials_rows or self.repo.get_financials(int(existing["id"]))
                return live_view, existing_fin, parsed.get("history", [])

            if existing and not financials_rows:
                # Preserve existing financials if Yahoo quoteSummary did not return income statements
                financials_rows = []
            saved = self.repo.upsert_stock_profile(stock_data, financials_rows or None)
            fin_out = self.repo.get_financials(int(saved["id"]))
            history = parsed.get("history", [])
            if history:
                get_cache().set_json(f"live:history:{saved['ticker']}", history, ttl_seconds=900)
            return saved, fin_out, history
        finally:
            if owns_client:
                await http_client.aclose()

    async def sync_indices(self, client: httpx.AsyncClient) -> list[dict[str, Any]]:
        """Fetch live NIFTY 50, SENSEX, BANK NIFTY, and INDIA VIX values."""
        indices: list[dict[str, Any]] = []
        for display_name, yahoo_sym in INDEX_SYMBOLS:
            try:
                parsed = await self._fetch_chart(yahoo_sym, client)
                change_pts = round(parsed["cmp"] - parsed["prev_close"], 2)
                indices.append(
                    {
                        "name": display_name,
                        "value": parsed["cmp"],
                        "change": change_pts,
                        "change_pct": parsed["day_change_pct"],
                    }
                )
            except Exception:
                continue

        if indices:
            get_cache().set_json("live:indices", indices, ttl_seconds=600)
        return indices

    async def sync_stock(self, ticker: str, client: httpx.AsyncClient) -> dict[str, Any] | None:
        """Fetch live quote + technicals for a single tracked stock and update DB + AI score."""
        stock = self.repo.get_stock_by_ticker(ticker)
        if not stock:
            return None

        exch = str(stock.get("exchange") or "NSE").upper()
        if exch == "MCX":
            updated, _, _ = await self.resolve_and_sync_instrument(stock["ticker"], exchange="MCX", client=client)
            return updated

        yahoo_sym = f"{stock['ticker']}.BO" if exch == "BSE" else to_yahoo_nse_symbol(stock["ticker"])
        parsed = await self._fetch_chart(yahoo_sym, client)
        updated = self.repo.update_stock_live_metrics(
            stock["ticker"],
            cmp=parsed["cmp"],
            prev_close=parsed["prev_close"],
            day_change_pct=parsed["day_change_pct"],
            high_52w=parsed["high_52w"],
            low_52w=parsed["low_52w"],
            dma_50=parsed["dma_50"],
            dma_200=parsed["dma_200"],
            rsi_14=parsed["rsi_14"],
            volume_ratio=parsed["volume_ratio"],
        )
        if updated:
            breakdown = score_stock(updated)
            self.repo.upsert_recommendation(
                stock_id=int(updated["id"]),
                ticker=breakdown.ticker,
                fundamental_score=breakdown.fundamental_score,
                technical_score=breakdown.technical_score,
                growth_score=breakdown.growth_score,
                risk_score=breakdown.risk_score,
                final_score=breakdown.final_score,
                rating=breakdown.rating,
                signal=breakdown.signal,
                reasons=breakdown.reasons,
            )
            cache = get_cache()
            if parsed["history"]:
                cache.set_json(f"live:history:{updated['ticker']}", parsed["history"], ttl_seconds=900)
            cache.delete(f"analysis:{updated['ticker']}")
        return updated

    async def sync_all(
        self,
        *,
        include_news: bool = True,
        client: httpx.AsyncClient | None = None,
    ) -> dict[str, Any]:
        """Synchronize all tracked NSE stocks, indices, and optionally live RSS news."""
        stocks = self.repo.list_stocks(limit=200)
        owns_client = client is None
        http_client = client or httpx.AsyncClient(
            timeout=6.0,
            headers={"User-Agent": "Mozilla/5.0 (compatible; MarketMitraAI/1.0)"},
        )

        stocks_updated = 0
        errors: list[str] = []
        indices_updated = 0
        news_added = 0

        try:
            indices = await self.sync_indices(http_client)
            indices_updated = len(indices)

            sem = asyncio.Semaphore(6)

            async def _worker(sym: str) -> None:
                nonlocal stocks_updated
                async with sem:
                    try:
                        res = await self.sync_stock(sym, http_client)
                        if res is not None:
                            stocks_updated += 1
                    except Exception as exc:
                        errors.append(f"{sym}: {exc}")

            await asyncio.gather(*[_worker(s["ticker"]) for s in stocks])

            if include_news:
                news_engine = NewsEngine(self.repo)
                inserted = await news_engine.refresh_live_rss(force=True, client=http_client)
                news_added = len(inserted)
        finally:
            if owns_client:
                await http_client.aclose()

        cache = get_cache()
        cache.clear_prefix("stocks:")
        cache.delete("dashboard:overview")

        status_payload = {
            "status": "ok" if stocks_updated > 0 or indices_updated > 0 or news_added > 0 else "offline-fallback",
            "source": "Yahoo Finance NSE (.NS) + ET/Moneycontrol RSS",
            "stocks_total": len(stocks),
            "stocks_updated": stocks_updated,
            "indices_updated": indices_updated,
            "news_added": news_added,
            "errors_count": len(errors),
            "last_synced_at": datetime.now(UTC).isoformat(),
        }
        cache.set_json("live:sync_status", status_payload, ttl_seconds=3600)
        return status_payload
