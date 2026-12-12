"""Unit and integration tests for Mutual Funds Engine, News search, and 3-Market Countdowns."""

from __future__ import annotations

import asyncio
import tempfile
import unittest
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import httpx
from fastapi.testclient import TestClient

from app.api.routes.market import compute_market_sessions
from app.core.cache import get_cache
from app.db.seed import seed_database
from app.db.session import DatabaseManager, set_db
from app.main import create_app
from app.services.live_market_sync import LiveMarketSyncService, parse_yahoo_intraday
from app.services.mutual_funds_engine import (
    MutualFundsEngine,
    compute_nav_metrics,
    infer_fund_category,
    parse_nav_points,
    simulate_historical_sip,
)


class TestMutualFundsAndMarketSessions(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._tmpdir = tempfile.TemporaryDirectory()
        db_path = Path(cls._tmpdir.name) / "test_mf_sessions.db"
        cls.db = DatabaseManager(f"sqlite:///{db_path}")
        set_db(cls.db)
        seed_database(cls.db)
        get_cache().clear_prefix("")
        cls.app = create_app()
        cls.client = TestClient(cls.app)

    @classmethod
    def tearDownClass(cls) -> None:
        cls._tmpdir.cleanup()

    def _auth_headers(self) -> dict[str, str]:
        res = self.client.post(
            "/api/v1/auth/login",
            json={"username": "aishwar", "password": "25393165"},
        )
        self.assertEqual(res.status_code, 200)
        return {"Authorization": f"Bearer {res.json()['access_token']}"}

    def test_nav_metrics_sip_and_category_inference(self) -> None:
        self.assertEqual(infer_fund_category("Equity Scheme - Flexi Cap Fund"), "Flexi Cap")
        self.assertEqual(infer_fund_category("Equity Scheme - ELSS"), "ELSS")
        self.assertEqual(infer_fund_category("Debt Scheme - Liquid Fund"), "Debt & Liquid")

        # Build 4 years of synthetic upward NAV data
        start = datetime(2023, 1, 1, tzinfo=UTC).date()
        raw_rows = []
        nav = 50.0
        for day_idx in range(0, 1465, 5):
            dt = start + timedelta(days=day_idx)
            nav *= 1.0045 if (day_idx // 5) % 2 == 0 else 0.9992
            raw_rows.append({"date": dt.strftime("%d-%m-%Y"), "nav": f"{nav:.4f}"})

        points = parse_nav_points(raw_rows)
        metrics = compute_nav_metrics(points, "Flexi Cap")
        self.assertGreater(metrics["latest_nav"], 80.0)
        self.assertIsNotNone(metrics["return_1y"])
        self.assertIsNotNone(metrics["return_3y"])
        self.assertGreater(metrics["return_3y"], 10.0)
        self.assertGreater(metrics["volatility_pct"], 0.0)

        sip = simulate_historical_sip(points, monthly_amount=5000.0, months=24)
        self.assertGreater(sip["months"], 20)
        self.assertGreater(sip["current_value"], sip["invested"])
        self.assertGreater(sip["abs_return_pct"], 0.0)

    def test_mutual_funds_engine_mock_fetch(self) -> None:
        get_cache().clear_prefix("mf:")
        sample_payload = {
            "meta": {
                "fund_house": "PPFAS Mutual Fund",
                "scheme_type": "Open Ended Schemes",
                "scheme_category": "Equity Scheme - Flexi Cap Fund",
                "scheme_code": 122639,
                "scheme_name": "Parag Parikh Flexi Cap Fund - Direct Plan - Growth",
                "isin_growth": "INF879O01027",
            },
            "data": [
                {"date": "07-12-2026", "nav": "96.8500"},
                {"date": "04-12-2026", "nav": "96.1000"},
                {"date": "07-12-2025", "nav": "81.2000"},
                {"date": "07-12-2023", "nav": "55.4000"},
            ],
        }

        def handler(request: httpx.Request) -> httpx.Response:
            if str(request.url).endswith("/122639"):
                return httpx.Response(200, json=sample_payload)
            if "/search" in str(request.url):
                return httpx.Response(
                    200,
                    json=[{"schemeCode": 122639, "schemeName": "Parag Parikh Flexi Cap Fund - Direct Plan - Growth"}],
                )
            return httpx.Response(404, json={})

        async def run_test() -> tuple[dict, list]:
            async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
                engine = MutualFundsEngine()
                detail = await engine.fetch_scheme_detail(122639, client=client)
                search = await engine.search_schemes("Parag Parikh", client=client)
                return detail, search

        detail, search = asyncio.run(run_test())
        self.assertEqual(detail["scheme_code"], 122639)
        self.assertEqual(detail["category"], "Flexi Cap")
        self.assertEqual(detail["latest_nav"], 96.85)
        self.assertAlmostEqual(detail["return_1y"], 19.27, places=1)
        self.assertEqual(len(search), 1)
        self.assertEqual(search[0]["scheme_code"], 122639)

    def test_nav_history_is_full_cached_and_resolves_to_next_available_business_day(self) -> None:
        get_cache().clear_prefix("mf:")
        today = datetime.now(ZoneInfo("Asia/Kolkata")).date()
        previous_day = today - timedelta(days=1)
        next_day = today
        older_day = today - timedelta(days=4)
        sample_payload = {
            "meta": {
                "fund_house": "PPFAS Mutual Fund",
                "scheme_type": "Open Ended Schemes",
                "scheme_category": "Equity Scheme - Flexi Cap Fund",
                "scheme_code": 122639,
                "scheme_name": "Parag Parikh Flexi Cap Fund - Direct Plan - Growth",
            },
            "data": [
                {"date": next_day.strftime("%d-%m-%Y"), "nav": "103.0000"},
                {"date": previous_day.strftime("%d-%m-%Y"), "nav": "102.0000"},
                {"date": older_day.strftime("%d-%m-%Y"), "nav": "100.0000"},
            ],
        }
        requests = 0

        def handler(_: httpx.Request) -> httpx.Response:
            nonlocal requests
            requests += 1
            return httpx.Response(200, json=sample_payload)

        async def run_test() -> tuple[dict, dict, dict]:
            async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
                engine = MutualFundsEngine()
                detail = await engine.fetch_scheme_detail(122639, client=client)
                cached_detail = await engine.fetch_scheme_detail(122639, client=client)
                purchase = await engine.resolve_purchase_nav(
                    122639,
                    today - timedelta(days=2),
                    2500,
                    client=client,
                )
                return detail, cached_detail, purchase

        detail, cached_detail, purchase = asyncio.run(run_test())
        self.assertEqual(requests, 1)
        self.assertEqual(
            [point["date"] for point in detail["nav_history"]],
            [older_day.isoformat(), previous_day.isoformat(), next_day.isoformat()],
        )
        self.assertEqual(detail["nav_history"], cached_detail["nav_history"])
        self.assertEqual(purchase["resolved_nav_date"], previous_day.isoformat())
        self.assertEqual(purchase["purchase_nav"], 102.0)
        self.assertEqual(purchase["units"], round(2500 / 102.0, 4))

    def test_market_sessions_countdown_all_3_markets(self) -> None:
        # Wed Dec 9 2026 12:30:00 IST = 07:00:00 UTC -> all 3 markets OPEN
        open_utc = datetime(2026, 12, 9, 7, 0, 0, tzinfo=UTC)
        sessions = {s["market"]: s for s in compute_market_sessions(open_utc)}
        self.assertEqual(set(sessions.keys()), {"NSE", "BSE", "MCX"})
        for m in ("NSE", "BSE", "MCX"):
            self.assertEqual(sessions[m]["status"], "OPEN")
            self.assertEqual(sessions[m]["countdown_label"], "Closes in")
        self.assertEqual(sessions["NSE"]["remaining_seconds"], 3 * 3600)
        self.assertEqual(sessions["MCX"]["remaining_seconds"], 11 * 3600)

        # Wed Dec 9 2026 16:00:00 IST = 10:30:00 UTC -> NSE/BSE CLOSED, MCX still OPEN
        evening_utc = datetime(2026, 12, 9, 10, 30, 0, tzinfo=UTC)
        eve_sessions = {s["market"]: s for s in compute_market_sessions(evening_utc)}
        self.assertEqual(eve_sessions["NSE"]["status"], "CLOSED")
        self.assertEqual(eve_sessions["BSE"]["status"], "CLOSED")
        self.assertEqual(eve_sessions["MCX"]["status"], "OPEN")

        # Wed Dec 9 2026 09:05:00 IST = 03:35:00 UTC -> NSE/BSE PRE-OPEN, MCX OPEN
        pre_utc = datetime(2026, 12, 9, 3, 35, 0, tzinfo=UTC)
        pre_sessions = {s["market"]: s for s in compute_market_sessions(pre_utc)}
        self.assertEqual(pre_sessions["NSE"]["status"], "PRE-OPEN")
        self.assertEqual(pre_sessions["BSE"]["status"], "PRE-OPEN")
        self.assertEqual(pre_sessions["MCX"]["status"], "OPEN")

    def test_api_endpoints_for_mutual_funds_news_and_sessions(self) -> None:
        headers = self._auth_headers()
        mf_list = self.client.get("/api/v1/mutual-funds", headers=headers)
        self.assertEqual(mf_list.status_code, 200)
        self.assertGreaterEqual(mf_list.json()["count"], 10)

        mf_detail = self.client.get("/api/v1/mutual-funds/122639", headers=headers)
        self.assertEqual(mf_detail.status_code, 200)
        self.assertEqual(mf_detail.json()["scheme_code"], 122639)

        purchase_nav = self.client.post(
            "/api/v1/mutual-funds/purchase-nav",
            headers=headers,
            json={
                "scheme_code": 122639,
                "invested_on": (date.today() - timedelta(days=2)).isoformat(),
                "amount": 1000,
            },
        )
        self.assertEqual(purchase_nav.status_code, 200)
        self.assertEqual(
            purchase_nav.json()["units"],
            round(1000 / purchase_nav.json()["purchase_nav"], 4),
        )

        mf_search = self.client.get("/api/v1/mutual-funds/search?q=Parag", headers=headers)
        self.assertEqual(mf_search.status_code, 200)
        self.assertGreaterEqual(mf_search.json()["count"], 1)

        sessions_res = self.client.get("/api/v1/market/sessions", headers=headers)
        self.assertEqual(sessions_res.status_code, 200)
        self.assertEqual(len(sessions_res.json()["markets"]), 3)

        news_search = self.client.get("/api/v1/news?q=HAL", headers=headers)
        self.assertEqual(news_search.status_code, 200)
        self.assertIn("source_counts", news_search.json())

        intraday_1m = self.client.get("/api/v1/analysis/RELIANCE/intraday?timeframe=1m", headers=headers)
        self.assertEqual(intraday_1m.status_code, 200)
        self.assertEqual(intraday_1m.json()["timeframe"], "1m")
        self.assertGreater(len(intraday_1m.json()["points"]), 10)

        intraday_1d = self.client.get("/api/v1/analysis/RELIANCE/intraday?timeframe=1D", headers=headers)
        self.assertEqual(intraday_1d.status_code, 200)
        self.assertEqual(intraday_1d.json()["timeframe"], "1D")
        self.assertGreater(len(intraday_1d.json()["points"]), 10)

    def test_parse_yahoo_intraday_and_mcx_scale(self) -> None:
        sample = {
            "chart": {
                "result": [
                    {
                        "meta": {"regularMarketPrice": 1310.5, "chartPreviousClose": 1295.0},
                        "timestamp": [1796800500, 1796800560, 1796800620],
                        "indicators": {
                            "quote": [
                                {
                                    "open": [1298.0, 1304.0, 1308.0],
                                    "high": [1305.0, 1309.0, 1312.0],
                                    "low": [1297.0, 1303.0, 1307.0],
                                    "close": [1304.0, 1308.0, 1310.5],
                                    "volume": [10000, 12000, 15000],
                                }
                            ]
                        },
                    }
                ]
            }
        }
        parsed = parse_yahoo_intraday(sample, scale=1.0, max_points=60)
        self.assertEqual(parsed["cmp"], 1310.5)
        self.assertEqual(parsed["prev_close"], 1295.0)
        self.assertEqual(len(parsed["points"]), 3)
        self.assertIn(":", parsed["points"][0]["month"])
        self.assertGreater(parsed["day_change"], 0)


if __name__ == "__main__":
    unittest.main()
