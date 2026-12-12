"""Tests for Live Market Sync Engine (Yahoo Finance .NS + ET/Moneycontrol RSS) and /market/sync API."""

from __future__ import annotations

import asyncio
import json
import tempfile
import unittest
from datetime import UTC, datetime
from pathlib import Path

import httpx
from fastapi.testclient import TestClient

from app.core.cache import get_cache
from app.db.repository import MarketRepository
from app.db.seed import SEED_STOCKS, seed_database
from app.db.session import DatabaseManager, set_db
from app.main import create_app
from app.services.live_market_sync import (
    LiveMarketSyncService,
    compute_rsi_14,
    compute_sma,
    parse_yahoo_chart,
    to_yahoo_nse_symbol,
)
from app.services.news_engine import NewsEngine, parse_rss_pubdate


def _mock_yahoo_chart_payload(price: float = 1355.5, prev: float = 1320.0) -> dict:
    closes = [1250.0 + i * 2.0 for i in range(54)] + [prev, price]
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


SAMPLE_RSS_XML = f"""<?xml version="1.0" encoding="UTF-8" ?>
<rss version="2.0">
  <channel>
    <title>ET Markets</title>
    <item>
      <title>RELIANCE and TCS lead Nifty 50 rally on strong FII inflows</title>
      <description>Strong institutional buying boosts RELIANCE and TCS shares.</description>
      <link>https://economictimes.indiatimes.com/markets/test-article</link>
      <pubDate>{datetime.now(UTC).strftime('%a, %d %b %Y %H:%M:%S +0000')}</pubDate>
    </item>
    <item>
      <title>Stale archived 2024 headline that should be skipped</title>
      <description>Old report.</description>
      <link>https://example.com/old</link>
      <pubDate>Tue, 23 Apr 2024 15:46:31 +0530</pubDate>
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
        self.assertEqual(parsed["history"][0]["date"], "2025-01-01")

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
        self.assertEqual(summary["stocks_updated"], len(SEED_STOCKS))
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
        self.assertEqual(summary["errors_count"], len(SEED_STOCKS))

    def test_market_sync_api_endpoints(self) -> None:
        client = TestClient(create_app())
        unauth_status = client.get("/api/v1/market/sync-status")
        self.assertEqual(unauth_status.status_code, 401)
        unauth_sync = client.post("/api/v1/market/sync?include_news=false")
        self.assertEqual(unauth_sync.status_code, 401)

        login_res = client.post(
            "/api/v1/auth/login",
            json={"username": "aishwar", "password": "25393165"},
        )
        self.assertEqual(login_res.status_code, 200)
        headers = {"Authorization": f"Bearer {login_res.json()['access_token']}"}

        status_res = client.get("/api/v1/market/sync-status", headers=headers)
        self.assertEqual(status_res.status_code, 200)
        self.assertIn("auto_sync_enabled", status_res.json())

        sync_res = client.post("/api/v1/market/sync?include_news=false", headers=headers)
        self.assertEqual(sync_res.status_code, 200)
        self.assertIn("last_synced_at", sync_res.json())

        bad_ticker = client.post("/api/v1/market/sync/BAD;TICKER", headers=headers)
        self.assertEqual(bad_ticker.status_code, 422)

    def test_resolve_unseeded_nse_bse_mcx_and_todays_news(self) -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            url_str = str(request.url)
            if "fc.yahoo.com" in url_str:
                return httpx.Response(200, text="ok")
            if "getcrumb" in url_str:
                return httpx.Response(200, text="testcrumb123")
            if "quoteSummary/WIPRO.NS" in url_str:
                return httpx.Response(
                    200,
                    json={
                        "quoteSummary": {
                            "result": [
                                {
                                    "assetProfile": {
                                        "sector": "Information Technology",
                                        "industry": "IT Services",
                                        "longBusinessSummary": "Wipro Limited is an Indian IT services company.",
                                    },
                                    "summaryDetail": {
                                        "trailingPE": {"raw": 22.5},
                                        "marketCap": {"raw": 300000 * 1e7},
                                        "dividendYield": {"raw": 0.025},
                                        "beta": {"raw": 0.88},
                                    },
                                    "defaultKeyStatistics": {"trailingEps": {"raw": 24.0}},
                                    "financialData": {
                                        "returnOnEquity": {"raw": 0.165},
                                        "debtToEquity": {"raw": 22.0},
                                        "revenueGrowth": {"raw": 0.08},
                                        "earningsGrowth": {"raw": 0.11},
                                    },
                                    "majorHoldersBreakdown": {
                                        "insidersPercentHeld": {"raw": 0.72},
                                        "institutionsPercentHeld": {"raw": 0.15},
                                    },
                                    "incomeStatementHistory": {"incomeStatementHistory": []},
                                }
                            ]
                        }
                    },
                )
            if "WIPRO.NS" in url_str:
                return httpx.Response(200, json=_mock_yahoo_chart_payload(545.0, 535.0))
            if "SUZLON.NS" in url_str:
                return httpx.Response(404, json={"chart": {"result": []}})
            if "SUZLON.BO" in url_str:
                return httpx.Response(200, json=_mock_yahoo_chart_payload(64.5, 62.0))
            if "USDINR=X" in url_str:
                return httpx.Response(200, json=_mock_yahoo_chart_payload(84.5, 84.4))
            if "GC=F" in url_str:
                return httpx.Response(200, json=_mock_yahoo_chart_payload(2650.0, 2630.0))
            return httpx.Response(404, json={"chart": {"result": []}})

        async def _run() -> tuple[dict, dict, dict]:
            async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
                nse_stock, _, _ = await self.service.resolve_and_sync_instrument(
                    "WIPRO", exchange="NSE", client=client
                )
                bse_stock, _, _ = await self.service.resolve_and_sync_instrument(
                    "SUZLON", exchange="AUTO", client=client
                )
                mcx_gold, _, _ = await self.service.resolve_and_sync_instrument(
                    "GOLD", exchange="MCX", client=client
                )
                return nse_stock, bse_stock, mcx_gold

        nse_stock, bse_stock, mcx_gold = asyncio.run(_run())
        self.assertEqual(nse_stock["ticker"], "WIPRO")
        self.assertEqual(nse_stock["exchange"], "NSE")
        self.assertEqual(nse_stock["pe_ratio"], 22.5)
        self.assertIsNotNone(self.repo.get_stock_by_ticker("WIPRO"))

        self.assertEqual(bse_stock["ticker"], "SUZLON")
        self.assertEqual(bse_stock["exchange"], "BSE")
        self.assertEqual(bse_stock["cmp"], 64.5)

        self.assertEqual(mcx_gold["ticker"], "GOLD")
        self.assertEqual(mcx_gold["exchange"], "MCX")
        self.assertGreater(mcx_gold["cmp"], 60000.0)

        # Verify RFC-2822 RSS date parsing normalizes to UTC ISO
        dt = parse_rss_pubdate("Mon, 07 Dec 2026 11:24:36 +0530")
        self.assertEqual(dt.utcoffset().total_seconds(), 0)
        self.assertEqual(dt.date().isoformat(), "2026-12-07")

        # Verify stale 2024 RSS items are filtered out while today's feed is served
        news_feed = NewsEngine(self.repo).get_news_feed()
        self.assertIn("date", news_feed)
        self.assertFalse(any("2024" in item["title"] for item in news_feed["items"]))


if __name__ == "__main__":
    unittest.main()
