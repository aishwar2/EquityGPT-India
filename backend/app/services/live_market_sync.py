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


def to_yahoo_nse_symbol(ticker: str) -> str:
    """Convert an NSE ticker like RELIANCE or M&M into Yahoo Finance .NS symbol."""
    clean = ticker.strip().upper()
    if clean.startswith("^") or clean.endswith(".NS") or clean.endswith(".BO"):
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
        meta.get("chartPreviousClose")
        or meta.get("previousClose")
        or (closes[-2] if len(closes) >= 2 else cmp)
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
    }


class LiveMarketSyncService:
    """Synchronizes live NSE quotes, Indian indices, and RSS news into MarketMitra AI."""

    def __init__(self, repo: MarketRepository) -> None:
        self.repo = repo

    async def _fetch_chart(self, symbol: str, client: httpx.AsyncClient) -> dict[str, Any]:
        base = get_settings().yahoo_finance_base_url.rstrip("/")
        url = f"{base}/{symbol}"
        resp = await client.get(url, params={"interval": "1d", "range": "1y"})
        if resp.status_code != 200:
            raise RuntimeError(f"Upstream HTTP {resp.status_code} for {symbol}")
        return parse_yahoo_chart(resp.json())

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

        parsed = await self._fetch_chart(to_yahoo_nse_symbol(stock["ticker"]), client)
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
