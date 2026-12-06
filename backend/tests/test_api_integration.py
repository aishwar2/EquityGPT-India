"""End-to-end FastAPI API & Database Integration Tests."""

from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from app.core.cache import get_cache
from app.db.seed import seed_database
from app.db.session import DatabaseManager, set_db
from app.main import create_app


class TestAPIIntegration(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._tmpdir = tempfile.TemporaryDirectory()
        db_path = Path(cls._tmpdir.name) / "test_marketmitra.db"
        cls.db = DatabaseManager(f"sqlite:///{db_path}")
        set_db(cls.db)
        seed_database(cls.db)
        get_cache().clear_prefix("")
        cls.app = create_app()
        cls.client = TestClient(cls.app)

    @classmethod
    def tearDownClass(cls) -> None:
        cls._tmpdir.cleanup()

    def test_health_and_security_headers(self) -> None:
        res = self.client.get("/api/v1/health")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual(body["status"], "healthy")
        self.assertEqual(body["database"], "ok")
        self.assertEqual(res.headers.get("X-Content-Type-Options"), "nosniff")
        self.assertEqual(res.headers.get("X-Frame-Options"), "DENY")

    def test_register_login_refresh_and_preferences_flow(self) -> None:
        reg = self.client.post(
            "/api/v1/auth/register",
            json={
                "email": "investor.new@marketmitra.ai",
                "full_name": "Rohan Kulkarni",
                "password": "SecurePassword#2026",
            },
        )
        self.assertEqual(reg.status_code, 201)
        tokens = reg.json()
        access = tokens["access_token"]
        refresh = tokens["refresh_token"]

        me = self.client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {access}"})
        self.assertEqual(me.status_code, 200)
        self.assertEqual(me.json()["email"], "investor.new@marketmitra.ai")

        upd = self.client.patch(
            "/api/v1/auth/preferences",
            headers={"Authorization": f"Bearer {access}"},
            json={"preferred_model": "qwen2.5", "risk_profile": "aggressive"},
        )
        self.assertEqual(upd.status_code, 200)
        self.assertEqual(upd.json()["preferred_model"], "qwen2.5")

        ref = self.client.post("/api/v1/auth/refresh", json={"refresh_token": refresh})
        self.assertEqual(ref.status_code, 200)
        self.assertIn("access_token", ref.json())

        google = self.client.post(
            "/api/v1/auth/google",
            json={"email": "oauth.user@gmail.com", "full_name": "OAuth User"},
        )
        self.assertEqual(google.status_code, 200)
        self.assertEqual(google.json()["user"]["auth_provider"], "google")

    def test_stocks_dashboard_and_analysis_endpoints(self) -> None:
        dash = self.client.get("/api/v1/dashboard")
        self.assertEqual(dash.status_code, 200)
        self.assertEqual(len(dash.json()["indices"]), 4)

        stocks = self.client.get("/stocks?q=TCS")
        self.assertEqual(stocks.status_code, 200)
        self.assertTrue(any(item["ticker"] == "TCS" for item in stocks.json()["items"]))

        analysis = self.client.get("/api/v1/analysis/INFY")
        self.assertEqual(analysis.status_code, 200)
        payload = analysis.json()
        self.assertEqual(payload["stock"]["ticker"], "INFY")
        self.assertGreaterEqual(payload["recommendation"]["final_score"], 0.0)
        self.assertEqual(len(payload["financials"]), 4)
        self.assertEqual(len(payload["price_history"]), 12)

        missing = self.client.get("/api/v1/analysis/NONEXISTENT99")
        self.assertEqual(missing.status_code, 404)

    def test_portfolio_csv_upload_and_crud(self) -> None:
        demo = self.client.post("/api/v1/auth/demo")
        self.assertEqual(demo.status_code, 200)
        token = demo.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

        csv_res = self.client.post(
            "/api/v1/portfolio/upload-csv",
            headers=headers,
            json={"csv_content": "Ticker,Qty,BuyPrice\nRELIANCE,20,1200\nTCS,15,3500\n"},
        )
        self.assertEqual(csv_res.status_code, 200)
        data = csv_res.json()
        self.assertEqual(len(data["holdings"]), 2)
        self.assertGreater(data["current_value"], 0)
        self.assertGreater(data["diversification_score"], 0)

        preview_res = self.client.post(
            "/api/v1/portfolio/analyze-csv",
            headers=headers,
            json={"csv_content": "Ticker,Qty,BuyPrice\nINFY,10,1700\n"},
        )
        self.assertEqual(preview_res.status_code, 200)
        self.assertEqual(preview_res.json()["portfolio_name"], "CSV Preview")

        file_res = self.client.post(
            "/api/v1/portfolio/upload-file",
            headers={**headers, "Content-Type": "text/csv"},
            content=b"Ticker,Qty,BuyPrice\nRELIANCE,20,1200\nTCS,15,3500\n",
        )
        self.assertEqual(file_res.status_code, 200)
        self.assertEqual(len(file_res.json()["holdings"]), 2)

        add_res = self.client.post(
            "/api/v1/portfolio/holdings",
            headers=headers,
            json={"ticker": "HAL", "quantity": 5, "buy_price": 4000},
        )
        self.assertEqual(add_res.status_code, 200)
        self.assertEqual(len(add_res.json()["holdings"]), 3)

        del_res = self.client.delete("/api/v1/portfolio/holdings/HAL", headers=headers)
        self.assertEqual(del_res.status_code, 200)
        self.assertEqual(len(del_res.json()["holdings"]), 2)

    def test_ipo_watchlist_recommendations_scanner_news_and_chat(self) -> None:
        ipos = self.client.get("/api/v1/ipo?status=open")
        self.assertEqual(ipos.status_code, 200)
        self.assertTrue(all(i["status"] == "open" for i in ipos.json()["items"]))

        recs = self.client.get("/api/v1/recommendations?limit=10")
        self.assertEqual(recs.status_code, 200)
        self.assertEqual(len(recs.json()["items"]), 10)

        scan = self.client.get("/api/v1/scanner?preset=growth")
        self.assertEqual(scan.status_code, 200)
        self.assertGreater(scan.json()["count"], 0)

        news = self.client.get("/api/v1/news?sentiment=Bullish")
        self.assertEqual(news.status_code, 200)
        self.assertTrue(all(n["sentiment"] == "Bullish" for n in news.json()["items"]))

        demo = self.client.post("/api/v1/auth/demo")
        headers = {"Authorization": f"Bearer {demo.json()['access_token']}"}
        w_add = self.client.post(
            "/api/v1/watchlist",
            headers=headers,
            json={"ticker": "TITAN", "target_price": 3900, "notes": "Festive demand"},
        )
        self.assertEqual(w_add.status_code, 200)
        self.assertTrue(any(w["ticker"] == "TITAN" for w in w_add.json()["items"]))

        w_del = self.client.delete("/api/v1/watchlist/TITAN", headers=headers)
        self.assertEqual(w_del.status_code, 200)
        self.assertFalse(any(w["ticker"] == "TITAN" for w in w_del.json()["items"]))

        chat = self.client.post(
            "/api/v1/chat",
            headers=headers,
            json={"message": "Suggest stocks under ₹500", "model": "llama3.2"},
        )
        self.assertEqual(chat.status_code, 200)
        self.assertIn("This is educational analysis and not financial advice.", chat.json()["reply"])

        single_stock = self.client.get("/api/v1/stocks/RELIANCE")
        self.assertEqual(single_stock.status_code, 200)
        self.assertEqual(single_stock.json()["ticker"], "RELIANCE")

        login_res = self.client.post(
            "/api/v1/auth/login",
            json={"email": "demo@marketmitra.ai", "password": "MarketMitra@2026"},
        )
        self.assertEqual(login_res.status_code, 200)

        google_url = self.client.get("/api/v1/auth/google/url")
        self.assertEqual(google_url.status_code, 200)

        unauth_me = self.client.get("/api/v1/auth/me")
        self.assertEqual(unauth_me.status_code, 401)

    def test_csrf_protection_enforced_when_cookie_present(self) -> None:
        csrf_res = self.client.get("/api/v1/auth/csrf-token")
        self.assertEqual(csrf_res.status_code, 200)
        csrf_token = csrf_res.json()["csrf_token"]

        # With csrf_token cookie set by TestClient, missing X-CSRF-Token must fail with 403
        blocked = self.client.post(
            "/api/v1/chat",
            json={"message": "Best defence stocks"},
        )
        self.assertEqual(blocked.status_code, 403)

        # With valid X-CSRF-Token header, request succeeds
        allowed = self.client.post(
            "/api/v1/chat",
            headers={"X-CSRF-Token": csrf_token},
            json={"message": "Best defence stocks"},
        )
        self.assertEqual(allowed.status_code, 200)


if __name__ == "__main__":
    unittest.main()
