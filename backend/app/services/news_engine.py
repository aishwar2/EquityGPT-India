"""Financial News Aggregation & AI Sentiment Engine (NSE News, Moneycontrol, Economic Times)."""

from __future__ import annotations

import os
import re
import xml.etree.ElementTree as ET
from datetime import UTC, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from typing import Any

import httpx

from app.core.cache import get_cache
from app.core.config import get_settings
from app.core.security import sanitize_text
from app.db.repository import MarketRepository

IST_TZ = timezone(timedelta(hours=5, minutes=30))

BULLISH_KEYWORDS = {
    "surge",
    "rally",
    "win",
    "order",
    "growth",
    "upgrade",
    "profit",
    "expansion",
    "beat",
    "strong",
    "rebound",
    "bullish",
    "liquidity",
    "oversubscribed",
}
BEARISH_KEYWORDS = {
    "fall",
    "drop",
    "headwind",
    "margin pressure",
    "decline",
    "downgrade",
    "loss",
    "miss",
    "slump",
    "bearish",
    "penalty",
    "debt",
    "discounting",
}

RSS_FEEDS: list[tuple[str, str]] = [
    ("Economic Times", "https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms"),
    ("Economic Times IPO", "https://economictimes.indiatimes.com/markets/ipos/fpos/rssfeeds/14655708.cms"),
    ("Livemint", "https://www.livemint.com/rss/markets"),
    ("CNBC TV18", "https://www.cnbctv18.com/commonfeeds/v1/cne/rss/market.xml"),
    ("Hindu BusinessLine", "https://www.thehindubusinessline.com/markets/feeder/default.rss"),
]


def ist_today_bounds(now_utc: datetime | None = None) -> tuple[str, str]:
    """Return `(YYYY-MM-DD in IST, UTC ISO start of today IST)`."""
    ref = now_utc or datetime.now(UTC)
    now_ist = ref.astimezone(IST_TZ)
    start_ist = now_ist.replace(hour=0, minute=0, second=0, microsecond=0)
    return now_ist.date().isoformat(), start_ist.astimezone(UTC).isoformat()


def parse_rss_pubdate(raw_pub: str | None) -> datetime:
    """Parse RFC-2822 or ISO-8601 RSS timestamp into a timezone-aware UTC datetime."""
    text = (raw_pub or "").strip()
    if not text:
        return datetime.now(UTC)
    try:
        dt = parsedate_to_datetime(text)
        return dt.astimezone(UTC) if dt.tzinfo else dt.replace(tzinfo=UTC)
    except Exception:
        pass
    try:
        dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
        return dt.astimezone(UTC) if dt.tzinfo else dt.replace(tzinfo=UTC)
    except Exception:
        return datetime.now(UTC)


def classify_sentiment(text: str) -> tuple[str, float]:
    """Classify headline/summary sentiment as Bullish, Bearish, or Neutral with score in [-1, 1]."""
    lowered = (text or "").lower()
    bull_hits = sum(1 for kw in BULLISH_KEYWORDS if kw in lowered)
    bear_hits = sum(1 for kw in BEARISH_KEYWORDS if kw in lowered)

    raw = (bull_hits - bear_hits) * 0.25
    score = max(-0.95, min(0.95, round(raw, 2)))
    if score >= 0.2:
        return "Bullish", score
    if score <= -0.2:
        return "Bearish", score
    return "Neutral", score


def summarize_news_item(title: str, raw_summary: str) -> str:
    """Create a concise AI takeaway summary from raw news text."""
    combined = f"{title.strip()}. {raw_summary.strip()}".strip()
    if len(combined) <= 180:
        return combined
    return combined[:177].rsplit(" ", 1)[0] + "..."


class NewsEngine:
    """Aggregates NSE News, Moneycontrol, and Economic Times with AI sentiment tagging."""

    def __init__(self, repo: MarketRepository) -> None:
        self.repo = repo

    def get_news_feed(
        self,
        source: str | None = None,
        sentiment: str | None = None,
        ticker: str | None = None,
        limit: int = 25,
        today_only: bool = True,
        search: str | None = None,
    ) -> dict[str, Any]:
        """Return filtered news items (prioritizing today's IST news) plus sentiment distribution."""
        today_str, today_start_utc = ist_today_bounds()
        items: list[dict[str, Any]] = []
        if today_only:
            items = self.repo.list_news(
                source=source,
                sentiment=sentiment,
                ticker=ticker,
                limit=limit,
                published_after=today_start_utc,
                search=search,
            )
        if not items:
            items = self.repo.list_news(
                source=source,
                sentiment=sentiment,
                ticker=ticker,
                limit=limit,
                search=search,
            )

        bullish = sum(1 for item in items if item["sentiment"] == "Bullish")
        bearish = sum(1 for item in items if item["sentiment"] == "Bearish")
        neutral = sum(1 for item in items if item["sentiment"] == "Neutral")
        source_counts: dict[str, int] = {}
        for item in items:
            src = str(item.get("source") or "Market News")
            source_counts[src] = source_counts.get(src, 0) + 1

        available_sources = sorted(
            {
                "Economic Times",
                "Economic Times IPO",
                "Livemint",
                "CNBC TV18",
                "Hindu BusinessLine",
                *source_counts.keys(),
            }
        )

        return {
            "date": today_str,
            "total": len(items),
            "sentiment_summary": {
                "bullish": bullish,
                "bearish": bearish,
                "neutral": neutral,
            },
            "source_counts": source_counts,
            "sources": available_sources,
            "items": [
                {
                    **item,
                    "tickers": [t.strip() for t in item["related_tickers"].split(",") if t.strip()],
                }
                for item in items
            ],
        }

    def _extract_tickers(self, text: str, known_tickers: list[str]) -> str:
        upper = text.upper()
        matched = [t for t in known_tickers if re.search(rf"\b{re.escape(t)}\b", upper)]
        return ",".join(matched[:4])

    async def ensure_todays_news(self, *, force: bool = False) -> list[dict[str, Any]]:
        """Ensure today's live market news has been refreshed recently (daily + periodic refresh)."""
        if os.getenv("PYTEST_CURRENT_TEST") and not force:
            return []

        today_str, today_start_utc = ist_today_bounds()
        cache = get_cache()
        cache_key = f"news:daily_refreshed:{today_str}"
        if not force and cache.get_json(cache_key) is not None:
            return []

        inserted = await self.refresh_live_rss(force=True)
        cache.set_json(cache_key, {"date": today_str, "added": len(inserted)}, ttl_seconds=1800)

        # Prune stale older-than-today news once today has live coverage
        todays_items = self.repo.list_news(published_after=today_start_utc, limit=10)
        if len(todays_items) >= 3:
            self.repo.prune_old_news(today_start_utc)
            cache.clear_prefix("dashboard:overview")
        return inserted

    async def refresh_live_rss(
        self,
        *,
        force: bool = False,
        client: httpx.AsyncClient | None = None,
    ) -> list[dict[str, Any]]:
        """Fetch today's live RSS headlines from Indian market feeds and persist new items."""
        settings = get_settings()
        if not force and not settings.enable_live_rss:
            return []

        known_tickers = [s["ticker"].upper() for s in self.repo.list_stocks(limit=200)]
        inserted: list[dict[str, Any]] = []
        owns_client = client is None
        http_client = client or httpx.AsyncClient(
            timeout=5.0,
            headers={"User-Agent": "Mozilla/5.0 (compatible; MarketMitraAI/1.0)"},
            follow_redirects=True,
        )
        now_utc = datetime.now(UTC)

        try:
            for source_name, url in RSS_FEEDS:
                try:
                    resp = await http_client.get(url)
                    if resp.status_code != 200:
                        continue
                    root = ET.fromstring(resp.text)
                    for item in root.findall(".//item")[:10]:
                        title = sanitize_text(item.findtext("title") or "", max_length=280)
                        desc = sanitize_text(item.findtext("description") or "", max_length=600)
                        link = (item.findtext("link") or url).strip()
                        pub_dt = parse_rss_pubdate(item.findtext("pubDate"))
                        # Skip stale feeds (e.g., frozen 2024 RSS archives) older than 36h
                        if (now_utc - pub_dt).total_seconds() > 36 * 3600:
                            continue
                        if not title:
                            continue
                        sentiment, score = classify_sentiment(f"{title} {desc}")
                        record = {
                            "title": title,
                            "source": source_name,
                            "url": link,
                            "raw_summary": desc or title,
                            "ai_summary": summarize_news_item(title, desc or title),
                            "sentiment": sentiment,
                            "sentiment_score": score,
                            "related_tickers": self._extract_tickers(f"{title} {desc}", known_tickers),
                            "published_at": pub_dt.isoformat(),
                        }
                        if self.repo.upsert_news_item(record):
                            inserted.append(record)
                except Exception:
                    continue
        finally:
            if owns_client:
                await http_client.aclose()
        return inserted
