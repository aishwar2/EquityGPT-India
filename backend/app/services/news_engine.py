"""Financial News Aggregation & AI Sentiment Engine (NSE News, Moneycontrol, Economic Times)."""

from __future__ import annotations

import re
import xml.etree.ElementTree as ET
from datetime import UTC, datetime
from typing import Any

import httpx

from app.core.config import get_settings
from app.core.security import sanitize_text
from app.db.repository import MarketRepository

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
    ("Moneycontrol", "https://www.moneycontrol.com/rss/marketreports.xml"),
]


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
    ) -> dict[str, Any]:
        """Return filtered news items plus sentiment distribution summary."""
        items = self.repo.list_news(source=source, sentiment=sentiment, ticker=ticker, limit=limit)

        bullish = sum(1 for item in items if item["sentiment"] == "Bullish")
        bearish = sum(1 for item in items if item["sentiment"] == "Bearish")
        neutral = sum(1 for item in items if item["sentiment"] == "Neutral")

        return {
            "total": len(items),
            "sentiment_summary": {
                "bullish": bullish,
                "bearish": bearish,
                "neutral": neutral,
            },
            "sources": ["NSE News", "Moneycontrol", "Economic Times"],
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

    async def refresh_live_rss(
        self,
        *,
        force: bool = False,
        client: httpx.AsyncClient | None = None,
    ) -> list[dict[str, Any]]:
        """Fetch live RSS headlines from Economic Times & Moneycontrol and persist new items."""
        settings = get_settings()
        if not force and not settings.enable_live_rss:
            return []

        known_tickers = [s["ticker"].upper() for s in self.repo.list_stocks(limit=200)]
        inserted: list[dict[str, Any]] = []
        owns_client = client is None
        http_client = client or httpx.AsyncClient(timeout=5.0, headers={"User-Agent": "MarketMitraAI/1.0"})

        try:
            for source_name, url in RSS_FEEDS:
                try:
                    resp = await http_client.get(url)
                    if resp.status_code != 200:
                        continue
                    root = ET.fromstring(resp.text)
                    for item in root.findall(".//item")[:5]:
                        title = sanitize_text(item.findtext("title") or "", max_length=280)
                        desc = sanitize_text(item.findtext("description") or "", max_length=600)
                        link = (item.findtext("link") or url).strip()
                        pub = (item.findtext("pubDate") or "").strip() or datetime.now(UTC).isoformat()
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
                            "published_at": pub,
                        }
                        if self.repo.upsert_news_item(record):
                            inserted.append(record)
                except Exception:
                    continue
        finally:
            if owns_client:
                await http_client.aclose()
        return inserted
