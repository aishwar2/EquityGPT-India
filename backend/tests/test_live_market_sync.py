"""Tests for Live Market Sync Engine (Yahoo Finance .NS + ET/Moneycontrol RSS) and /market/sync API."""

from __future__ import annotations

import asyncio
import json
import tempfile
import unittest
from pathlib import Path

import httpx
from fastapi.testclient import TestClient

from app.core.cache import get_cache
from app.db.repository import MarketRepository
from app.db.seed import seed_database
from app.db.session import DatabaseManager, set_db
from app.main import create_app
from app.services.live_market_sync import (
    LiveMarketSyncService,
    compute_rsi_14,
    compute_sma,
    parse_yahoo_chart,
    to_yahoo_nse_symbol,
)


def _mock_yahoo_chart_payload(price: float = 1355.5, prev: float = 1320.0) -> dict:
    closes = [1250.0 + i * 2.0 for i in range(55)] + [price]
    highs = [c + 12.0 for c in closes]
    lows = [c - 10.0 for c in closes]
    vols = [1_200_000.0] * (len(closes) - 1) + [1_850_000.0]
    timestamps = [1_735_689_600 + i * 86400 for i in range(len(closes))]
    return {
        "chart": {
            "result": [
                {
                    "meta": {
                        "regularMarketPrice": price,
                        "chartPreviousClose": prev,
                        "fiftyTwoWeekHigh": max(highs),
                        "fiftyTwoWeekLow": min(lows),
                    },
                    "timestamp": timestamps,
                    "indicators": {
                        "quote": [
                            {
                                "close": closes,
                                "high": highs,
                                "low": lows,
                                "volume": vols,
                            }
                        ]
                    },
                }
            ]
        }
    }


SAMPLE_RSS_XML = """<?xml version="1.0" encoding="UTF-8" ?>
<rss version="2.0">
  <channel>
    <title>ET Markets</title>
    <item>
      <title>RELIANCE and TCS lead Nifty 50 rally on strong FII inflows</title>
      <description>Strong institutional buying boosts RELIANCE and TCS shares.</description>
      <link>https://economictimes.indiatimes.com/markets/test-article</link>
      <pubDate>2026-12-06T14:00:00Z</pubDate>
    </item>
  </channel>
</rss>"""


class TestLiveMarketSync(unittest.TestCase):
    def setUp(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory()
        db_path = Path(self._tmpdir.name) / "live_sync_test.db"
        self.db = DatabaseManager(f"sqlite:///{db_path}")
        set_db(self.db)
        seed_database(self.db)
        get_cache().clear_prefix("")
        self.repo = MarketRepository(self.db)
        self.service = LiveMarketSyncService(self.repo)

    def tearDown(self) -> None:
        self._tmpdir.cleanup()

    def test_technical_helpers_and_chart_parser(self) -> None:
        self.assertEqual(to_yahoo_nse_symbol("reliance"), "RELIANCE.NS")
        self.assertEqual(to_yahoo_nse_symbol("^NSEI"), "^NSEI")
        self.assertEqual(compute_sma([100.0, 110.0, 120.0], 2), 115.0)
        self.assertEqual(compute_sma([], 50), 0.0)

        uptrend = [100.0 + i for i in range(25)]
        self.assertGreater(compute_rsi_14(uptrend), 80.0)
        self.assertEqual(compute_rsi_14([100.0, 101.0]), 50.0)

        parsed = parse_yahoo_chart(_mock_yahoo_chart_payload(1355.5, 1320.0))
        self.assertEqual(parsed["cmp"], 1355.5)
        self.assertEqual(parsed["prev_close"], 1320.0)
        self.assertGreater(parsed["day_change_pct"], 2.0)
        self.assertGreater(parsed["volume_ratio"], 1.3)
        self.assertTrue(len(parsed["history"]) >= 1)

        with self.assertRaises(ValueError):
            parse_yahoo_chart({"chart": {"result": []}})

    def test_sync_all_updates_stocks_indices_and_rss_news(self) -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            url_str = str(request.url)
            if "rss" in url_str:
                return httpx.Response(200, text=SAMPLE_RSS_XML)
            if "%5ENSEI" in url_str or "^NSEI" in url_str:
                return httpx.Response(200, json=_mock_yahoo_chart_payload(24910.25, 24677.80))
            return httpx.Response(200, json=_mock_yahoo_chart_payload(1410.0, 1380.0))

        async def _run() -> dict:
            async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
                return await self.service.sync_all(include_news=True, client=client)

        summary = asyncio.run(_run())
        self.assertEqual(summary["status"], "ok")
        self.assertEqual(summary["stocks_updated"], 26)
        self.assertEqual(summary["indices_updated"], 4)
        self.assertEqual(summary["news_added"], 1)

        rel = self.repo.get_stock_by_ticker("RELIANCE")
        self.assertIsNotNone(rel)
        self.assertEqual(rel["cmp"], 1410.0)
        self.assertIsNotNone(get_cache().get_json("live:indices"))
        self.assertIsNotNone(get_cache().get_json("live:history:RELIANCE"))

        # Deduplication check on second RSS run
        async def _run_again() -> dict:
            async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
                return await self.service.sync_all(include_news=True, client=client)

        summary2 = asyncio.run(_run_again())
        self.assertEqual(summary2["news_added"], 0)

    def test_sync_handles_upstream_failures_gracefully(self) -> None:
        def fail_handler(_request: httpx.Request) -> httpx.Response:
            return httpx.Response(503, text="Service Unavailable")

        async def _run() -> dict:
            async with httpx.AsyncClient(transport=httpx.MockTransport(fail_handler)) as client:
                return await self.service.sync_all(include_news=True, client=client)

        summary = asyncio.run(_run())
        self.assertEqual(summary["status"], "offline-fallback")
        self.assertEqual(summary["stocks_updated"], 0)
        self.assertEqual(summary["errors_count"], 26)

    def test_market_sync_api_endpoints(self) -> None:
        client = TestClient(create_app())
        status_res = client.get("/api/v1/market/sync-status")
        self.assertEqual(status_res.status_code, 200)
        self.assertIn("auto_sync_enabled", status_res.json())

        sync_res = client.post("/api/v1/market/sync?include_news=false")
        self.assertEqual(sync_res.status_code, 200)
        self.assertIn("last_synced_at", sync_res.json())

        bad_ticker = client.post("/api/v1/market/sync/BAD;TICKER")
        self.assertEqual(bad_ticker.status_code, 422)


if __name__ == "__main__":
    unittest.main()
