"""End-to-end FastAPI API & Database Integration Tests."""

from __future__ import annotations

import base64
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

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

    def test_profile_image_sync_persists_for_authenticated_account(self) -> None:
        headers = self._auth_headers()
        image_bytes = b"\x89PNG\r\n\x1a\n" + b"small-test-image"
        image_data = "data:image/png;base64," + base64.b64encode(image_bytes).decode("ascii")

        updated = self.client.put(
            "/api/v1/auth/profile-image",
            headers=headers,
            json={"profile_image": image_data},
        )
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(updated.json()["profile_image"], image_data)

        fetched = self.client.get("/api/v1/auth/me", headers=headers)
        self.assertEqual(fetched.status_code, 200)
        self.assertEqual(fetched.json()["profile_image"], image_data)

        removed = self.client.put(
            "/api/v1/auth/profile-image",
            headers=headers,
            json={"profile_image": None},
        )
        self.assertEqual(removed.status_code, 200)
        self.assertIsNone(removed.json()["profile_image"])

    def test_profile_image_rejects_mismatched_mime_type(self) -> None:
        response = self.client.put(
            "/api/v1/auth/profile-image",
            headers=self._auth_headers(),
            json={"profile_image": "data:image/png;base64," + base64.b64encode(b"not an image").decode("ascii")},
        )
        self.assertEqual(response.status_code, 422)

    def test_admin_can_add_and_delete_tracked_stock(self) -> None:
        headers = self._auth_headers()
        created = self.client.post(
            "/api/v1/admin/stocks",
            headers=headers,
            json={
                "ticker": "TESTADMIN",
                "name": "Test Admin Stock",
                "exchange": "NSE",
                "sector": "Technology",
                "cmp": 125.5,
                "prev_close": 123.0,
            },
        )
        self.assertEqual(created.status_code, 200)
        self.assertEqual(created.json()["ticker"], "TESTADMIN")

        duplicate = self.client.post(
            "/api/v1/admin/stocks",
            headers=headers,
            json={
                "ticker": "TESTADMIN",
                "name": "Duplicate Admin Stock",
                "exchange": "NSE",
                "sector": "Technology",
            },
        )
        self.assertEqual(duplicate.status_code, 409)

        deleted = self.client.delete(
            "/api/v1/admin/stocks/TESTADMIN",
            headers=headers,
        )
        self.assertEqual(deleted.status_code, 200)
        self.assertTrue(deleted.json()["deleted"])

        missing = self.client.delete(
            "/api/v1/admin/stocks/TESTADMIN",
            headers=headers,
        )
        self.assertEqual(missing.status_code, 404)

    def _auth_headers(self) -> dict[str, str]:
        login_res = self.client.post(
            "/api/v1/auth/login",
            json={"username": "aishwar", "password": "25393165"},
        )
        self.assertEqual(login_res.status_code, 200)
        return {"Authorization": f"Bearer {login_res.json()['access_token']}"}

    def test_restricted_access_and_authorized_login_flow(self) -> None:
        self.client.cookies.clear()
        # Demo login and Google OAuth remain disabled
        demo = self.client.post("/api/v1/auth/demo")
        self.assertEqual(demo.status_code, 403)

        google_url = self.client.get("/api/v1/auth/google/url")
        self.assertEqual(google_url.status_code, 403)

        google = self.client.post(
            "/api/v1/auth/google",
            json={"email": "oauth.user@gmail.com", "full_name": "OAuth User"},
        )
        self.assertEqual(google.status_code, 403)

        # New user registration sends email OTP, waits for verification + admin approval
        reg = self.client.post(
            "/api/v1/auth/register/request-otp",
            json={
                "email": "investor.new@marketmitra.ai",
                "full_name": "Rohan Kulkarni",
                "password": "SecurePassword#2026",
            },
        )
        self.assertEqual(reg.status_code, 200)
        otp_payload = reg.json()
        self.assertEqual(otp_payload["status"], "otp_sent")
        dev_otp = otp_payload["dev_otp"]
        self.assertEqual(len(dev_otp), 6)

        bad_otp = self.client.post(
            "/api/v1/auth/register/verify-otp",
            json={"email": "investor.new@marketmitra.ai", "otp": "000000" if dev_otp != "000000" else "999999"},
        )
        self.assertEqual(bad_otp.status_code, 400)

        verified = self.client.post(
            "/api/v1/auth/register/verify-otp",
            json={"email": "investor.new@marketmitra.ai", "otp": dev_otp},
        )
        self.assertEqual(verified.status_code, 201)
        self.assertTrue(verified.json()["pending_approval"])

        # Cannot log in before Aishwar approves
        pending_login = self.client.post(
            "/api/v1/auth/login",
            json={"username": "investor.new@marketmitra.ai", "password": "SecurePassword#2026"},
        )
        self.assertEqual(pending_login.status_code, 403)

        # Admin approves newly registered user -> login succeeds
        admin_headers = self._auth_headers()
        users_list = self.client.get("/api/v1/admin/users", headers=admin_headers).json()["items"]
        new_user_row = next(u for u in users_list if u["email"] == "investor.new@marketmitra.ai")
        self.assertTrue(new_user_row["email_verified"])
        self.assertFalse(new_user_row["is_active"])

        approve = self.client.patch(
            f"/api/v1/admin/users/{new_user_row['id']}",
            headers=admin_headers,
            json={"is_active": True},
        )
        self.assertEqual(approve.status_code, 200)
        self.assertTrue(approve.json()["is_active"])

        approved_login = self.client.post(
            "/api/v1/auth/login",
            json={"username": "investor.new@marketmitra.ai", "password": "SecurePassword#2026"},
        )
        self.assertEqual(approved_login.status_code, 200)

        # Clean up test user and clear cookies before checking unauthenticated endpoints
        self.client.delete(f"/api/v1/admin/users/{new_user_row['id']}", headers=admin_headers)
        self.client.cookies.clear()

        # Legacy demo user and invalid credentials cannot log in
        legacy_login = self.client.post(
            "/api/v1/auth/login",
            json={"username": "demo@marketmitra.ai", "password": "MarketMitra@2026"},
        )
        self.assertEqual(legacy_login.status_code, 401)

        bad_pass = self.client.post(
            "/api/v1/auth/login",
            json={"username": "aishwar", "password": "wrong-password"},
        )
        self.assertEqual(bad_pass.status_code, 401)

        # Unauthenticated requests to app routes are blocked
        for path in (
            "/api/v1/auth/me",
            "/api/v1/dashboard",
            "/stocks?q=TCS",
            "/api/v1/analysis/INFY",
            "/api/v1/portfolio",
            "/api/v1/watchlist",
            "/api/v1/ipo?status=open",
            "/api/v1/recommendations?limit=10",
            "/api/v1/scanner?preset=growth",
            "/api/v1/news?sentiment=Bullish",
        ):
            res = self.client.get(path)
            self.assertEqual(res.status_code, 401, f"Expected 401 for unauthenticated GET {path}")

        unauth_chat = self.client.post("/api/v1/chat", json={"message": "Best defence stocks"})
        self.assertEqual(unauth_chat.status_code, 401)

        # Authorized login succeeds
        login_res = self.client.post(
            "/api/v1/auth/login",
            json={"username": "aishwar", "password": "25393165"},
        )
        self.assertEqual(login_res.status_code, 200)
        tokens = login_res.json()
        access = tokens["access_token"]
        refresh = tokens["refresh_token"]

        me = self.client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {access}"})
        self.assertEqual(me.status_code, 200)
        self.assertEqual(me.json()["email"], "aishwar")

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

    def test_stocks_dashboard_and_analysis_endpoints(self) -> None:
        headers = self._auth_headers()
        dash = self.client.get("/api/v1/dashboard", headers=headers)
        self.assertEqual(dash.status_code, 200)
        dash_body = dash.json()
        self.assertEqual(len(dash_body["indices"]), 4)
        self.assertEqual(len(dash_body["top_gainers"]), 10)
        self.assertEqual(len(dash_body["top_losers"]), 10)
        self.assertEqual(len(dash_body["top_20_gainers"]), 20)
        self.assertEqual(len(dash_body["top_20_losers"]), 20)
        self.assertIn("market_command_center", dash_body)
        mcc = dash_body["market_command_center"]
        self.assertIn(mcc["current"]["nature"], {"Bullish", "Bearish", "Neutral"})
        self.assertIn(mcc["yesterday"]["nature"], {"Bullish", "Bearish", "Neutral"})
        self.assertGreater(mcc["yesterday"]["nifty_prev_close"], 0)
        self.assertGreater(mcc["yesterday"]["sensex_prev_close"], 0)
        self.assertIn(mcc["tomorrow_outlook"]["bias"], {"Bullish", "Bearish", "Neutral"})
        self.assertIn("ipo_overview", dash_body)

        stocks = self.client.get("/stocks?q=TCS", headers=headers)
        self.assertEqual(stocks.status_code, 200)
        self.assertTrue(any(item["ticker"] == "TCS" for item in stocks.json()["items"]))

        analysis = self.client.get("/api/v1/analysis/INFY", headers=headers)
        self.assertEqual(analysis.status_code, 200)
        payload = analysis.json()
        self.assertEqual(payload["stock"]["ticker"], "INFY")
        self.assertGreaterEqual(payload["recommendation"]["final_score"], 0.0)
        self.assertEqual(len(payload["financials"]), 4)
        self.assertGreaterEqual(len(payload["price_history"]), 12)
        self.assertTrue(all(point["price"] > 0 for point in payload["price_history"]))

        missing = self.client.get("/api/v1/analysis/NONEXISTENT99", headers=headers)
        self.assertEqual(missing.status_code, 404)

    def test_portfolio_csv_upload_and_crud(self) -> None:
        headers = self._auth_headers()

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
        self.assertEqual(len(data["monthly_pnl"]), 12)
        self.assertIn("news_alerts", data)

        p_alert = self.client.post(
            "/api/v1/portfolio/alerts/send-now",
            headers=headers,
            json={"recipient_email": "aishwar@marketmitra.ai"},
        )
        self.assertEqual(p_alert.status_code, 200)
        self.assertEqual(p_alert.json()["status"], "sent")
        self.assertIn("Portfolio Summary:", p_alert.json()["preview_text"])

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

        async def fake_resolve(_self, sym: str, exchange: str = "AUTO"):
            row = {
                "ticker": sym,
                "name": f"{sym} Limited",
                "exchange": "NSE",
                "sector": "Industrials",
                "industry": "Engineering",
                "market_cap_category": "Small Cap",
                "cmp": 500.0,
                "prev_close": 480.0,
                "day_change_pct": 4.17,
                "high_52w": 550.0,
                "low_52w": 250.0,
                "market_cap_cr": 4200.0,
                "pe_ratio": 18.5,
                "sector_pe": 24.0,
                "eps": 27.0,
                "roe": 16.5,
                "roce": 19.0,
                "debt_to_equity": 0.25,
                "promoter_holding": 62.0,
                "fii_holding": 8.0,
                "dii_holding": 6.0,
                "revenue_growth_yoy": 22.0,
                "profit_growth_yoy": 26.0,
                "dividend_yield": 0.8,
                "rsi_14": 58.0,
                "dma_50": 460.0,
                "dma_200": 410.0,
                "beta": 1.1,
                "volume_ratio": 1.4,
                "themes": "Manufacturing",
                "description": f"{sym} live profile",
            }
            return row, [], None

        with (
            patch("app.api.routes.portfolio._live_resolution_enabled", return_value=True),
            patch("app.api.routes.portfolio.LiveMarketSyncService.resolve_and_sync_instrument", new=fake_resolve),
        ):
            unseeded = self.client.post(
                "/api/v1/portfolio/upload-csv",
                headers=headers,
                json={"csv_content": "Ticker,Qty,BuyPrice\nANLON,100,250\nOPTIEMUS,50,350\n"},
            )
            self.assertEqual(unseeded.status_code, 200)
            u_body = unseeded.json()
            self.assertEqual(len(u_body["holdings"]), 2)
            self.assertGreater(u_body["total_pnl"], 0.0)
            self.assertEqual(u_body["holdings"][0]["cmp"], 500.0)

            synced = self.client.post("/api/v1/portfolio/sync", headers=headers)
            self.assertEqual(synced.status_code, 200)
            self.assertEqual(synced.json()["holdings"][0]["cmp"], 500.0)

    def test_ipo_watchlist_recommendations_scanner_news_and_chat(self) -> None:
        headers = self._auth_headers()

        ipos = self.client.get("/api/v1/ipo?status=open", headers=headers)
        self.assertEqual(ipos.status_code, 200)
        self.assertTrue(all(i["status"] == "open" for i in ipos.json()["items"]))

        recs = self.client.get("/api/v1/recommendations?limit=10", headers=headers)
        self.assertEqual(recs.status_code, 200)
        self.assertEqual(len(recs.json()["items"]), 10)

        scan = self.client.get("/api/v1/scanner?preset=growth", headers=headers)
        self.assertEqual(scan.status_code, 200)
        self.assertGreater(scan.json()["count"], 0)
        advisory = scan.json()["advisory"]
        self.assertEqual(len(advisory["buy_picks"]), 20)
        self.assertEqual(len(advisory["sell_fast_picks"]), 20)
        self.assertIn("lower_circuit", advisory["buy_picks"][0])
        self.assertIn("upper_circuit", advisory["buy_picks"][0])

        news = self.client.get("/api/v1/news?sentiment=Bullish", headers=headers)
        self.assertEqual(news.status_code, 200)
        self.assertTrue(all(n["sentiment"] == "Bullish" for n in news.json()["items"]))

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

        w_nse = self.client.get("/api/v1/watchlist?exchange=NSE", headers=headers)
        self.assertEqual(w_nse.status_code, 200)
        self.assertTrue(all(w.get("exchange") == "NSE" for w in w_nse.json()["items"]))

        alert_upd = self.client.patch(
            "/api/v1/watchlist/alerts",
            headers=headers,
            json={
                "eod_alerts_enabled": True,
                "alert_email": "aishwar@marketmitra.ai",
                "alert_send_time_ist": "15:45",
            },
        )
        self.assertEqual(alert_upd.status_code, 200)
        self.assertTrue(alert_upd.json()["eod_alerts_enabled"])

        alert_send = self.client.post(
            "/api/v1/watchlist/alerts/send-now",
            headers=headers,
            json={"recipient_email": "aishwar@marketmitra.ai"},
        )
        self.assertEqual(alert_send.status_code, 200)
        self.assertEqual(alert_send.json()["status"], "sent")
        self.assertIn("Watchlist Breakdown:", alert_send.json()["preview_text"])

        chat = self.client.post(
            "/api/v1/chat",
            headers=headers,
            json={"message": "Suggest stocks under ₹500", "model": "llama3.2"},
        )
        self.assertEqual(chat.status_code, 200)
        self.assertIn("This is educational analysis and not financial advice.", chat.json()["reply"])

        single_stock = self.client.get("/api/v1/stocks/RELIANCE", headers=headers)
        self.assertEqual(single_stock.status_code, 200)
        self.assertEqual(single_stock.json()["ticker"], "RELIANCE")

    def test_csrf_protection_enforced_when_cookie_present(self) -> None:
        self.client.cookies.clear()
        headers = self._auth_headers()
        csrf_res = self.client.get("/api/v1/auth/csrf-token")
        self.assertEqual(csrf_res.status_code, 200)
        csrf_token = csrf_res.json()["csrf_token"]

        # With csrf_token cookie set by TestClient and no Bearer header, missing X-CSRF-Token must fail with 403
        blocked = self.client.post(
            "/api/v1/chat",
            json={"message": "Best defence stocks"},
        )
        self.assertEqual(blocked.status_code, 403)

        # With valid X-CSRF-Token header and Bearer token, request succeeds
        allowed = self.client.post(
            "/api/v1/chat",
            headers={**headers, "X-CSRF-Token": csrf_token},
            json={"message": "Best defence stocks"},
        )
        self.assertEqual(allowed.status_code, 200)

    def test_admin_user_management_crud_and_authorization(self) -> None:
        self.client.cookies.clear()
        headers = self._auth_headers()

        # Primary authorized account has admin flag
        me = self.client.get("/api/v1/auth/me", headers=headers)
        self.assertEqual(me.status_code, 200)
        self.assertTrue(me.json()["is_admin"])
        admin_id = me.json()["id"]

        # List users
        listing = self.client.get("/api/v1/admin/users", headers=headers)
        self.assertEqual(listing.status_code, 200)
        self.assertGreaterEqual(listing.json()["total"], 1)
        self.assertTrue(any(u["email"] == "aishwar" and u["is_admin"] for u in listing.json()["items"]))

        # Create a standard authorized user
        created = self.client.post(
            "/api/v1/admin/users",
            headers=headers,
            json={
                "username": "priya.sharma",
                "full_name": "Priya Sharma",
                "password": "PriyaPass#2026",
                "preferred_model": "qwen2.5",
                "risk_profile": "conservative",
                "is_active": True,
                "is_admin": False,
            },
        )
        self.assertEqual(created.status_code, 201)
        new_user = created.json()
        new_id = new_user["id"]
        self.assertFalse(new_user["is_admin"])
        self.assertTrue(new_user["is_active"])

        # Duplicate username rejected with 409
        dup = self.client.post(
            "/api/v1/admin/users",
            headers=headers,
            json={
                "username": "priya.sharma",
                "full_name": "Priya Duplicate",
                "password": "PriyaPass#2026",
            },
        )
        self.assertEqual(dup.status_code, 409)

        # Standard user can log in, but is blocked from admin endpoints (403)
        user_login = self.client.post(
            "/api/v1/auth/login",
            json={"username": "priya.sharma", "password": "PriyaPass#2026"},
        )
        self.assertEqual(user_login.status_code, 200)
        user_headers = {"Authorization": f"Bearer {user_login.json()['access_token']}"}
        forbidden_admin = self.client.get("/api/v1/admin/users", headers=user_headers)
        self.assertEqual(forbidden_admin.status_code, 403)

        # Suspend user -> login blocked; re-approve + reset password -> new password works
        suspended = self.client.patch(
            f"/api/v1/admin/users/{new_id}",
            headers=headers,
            json={"is_active": False},
        )
        self.assertEqual(suspended.status_code, 200)
        self.assertFalse(suspended.json()["is_active"])

        blocked_login = self.client.post(
            "/api/v1/auth/login",
            json={"username": "priya.sharma", "password": "PriyaPass#2026"},
        )
        self.assertEqual(blocked_login.status_code, 403)

        reactivated = self.client.patch(
            f"/api/v1/admin/users/{new_id}",
            headers=headers,
            json={"is_active": True, "password": "NewPriya#2026"},
        )
        self.assertEqual(reactivated.status_code, 200)
        self.assertTrue(reactivated.json()["is_active"])

        new_pw_login = self.client.post(
            "/api/v1/auth/login",
            json={"username": "priya.sharma", "password": "NewPriya#2026"},
        )
        self.assertEqual(new_pw_login.status_code, 200)

        # Cannot promote another user to admin or create another admin
        promote_attempt = self.client.patch(
            f"/api/v1/admin/users/{new_id}",
            headers=headers,
            json={"is_admin": True},
        )
        self.assertEqual(promote_attempt.status_code, 400)

        create_admin_attempt = self.client.post(
            "/api/v1/admin/users",
            headers=headers,
            json={
                "username": "second.admin",
                "full_name": "Second Admin",
                "password": "StrongPass#2026",
                "is_admin": True,
            },
        )
        self.assertEqual(create_admin_attempt.status_code, 400)

        # SMTP config endpoint works for primary admin and masks password
        smtp_upd = self.client.put(
            "/api/v1/admin/smtp",
            headers=headers,
            json={
                "smtp_host": "smtp.gmail.com",
                "smtp_port": 587,
                "smtp_user": "alerts@marketmitra.ai",
                "smtp_password": "app-secret-password",
                "smtp_from": "alerts@marketmitra.ai",
                "smtp_use_tls": True,
            },
        )
        self.assertEqual(smtp_upd.status_code, 200)
        self.assertTrue(smtp_upd.json()["configured"])
        self.assertTrue(smtp_upd.json()["has_password"])
        self.assertNotIn("app-secret-password", smtp_upd.text)

        smtp_get = self.client.get("/api/v1/admin/smtp", headers=headers)
        self.assertEqual(smtp_get.status_code, 200)
        self.assertEqual(smtp_get.json()["smtp_host"], "smtp.gmail.com")
        self.db.execute_write("DELETE FROM system_settings WHERE setting_key = 'smtp_config'")

        # Self-protection guards
        self_deactivate = self.client.patch(
            f"/api/v1/admin/users/{admin_id}",
            headers=headers,
            json={"is_active": False},
        )
        self.assertEqual(self_deactivate.status_code, 400)

        self_delete = self.client.delete(f"/api/v1/admin/users/{admin_id}", headers=headers)
        self.assertEqual(self_delete.status_code, 400)

        # Delete created user
        deleted = self.client.delete(f"/api/v1/admin/users/{new_id}", headers=headers)
        self.assertEqual(deleted.status_code, 200)
        self.assertTrue(deleted.json()["deleted"])

    def test_ipo_live_sync_endpoint(self) -> None:
        headers = self._auth_headers()
        sample_synced = [
            {
                "company": "Encube Ethicals Limited",
                "symbol": "ENCUBE",
                "sector": "NSE Mainboard",
                "status": "open",
                "issue_price_min": 625.0,
                "issue_price_max": 657.0,
                "lot_size": 22,
                "issue_size_cr": 2830.0,
                "gmp": 215.0,
                "qib_subscription": 16.27,
                "nii_subscription": 36.25,
                "retail_subscription": 3.35,
                "total_subscription": 14.04,
                "open_date": "2026-12-03",
                "close_date": "2026-12-07",
                "listing_date": "2026-12-11",
                "fundamentals_note": "NSE Mainboard (Offer for Sale)",
            }
        ]

        async def fake_sync(self_engine):
            self_engine.repo.replace_live_ipos(sample_synced)
            return sample_synced

        with patch("app.api.routes.ipo.LiveIPOSyncEngine.sync_live_ipos", new=fake_sync):
            sync_res = self.client.post("/api/v1/ipo/sync", headers=headers)
        self.assertEqual(sync_res.status_code, 200)
        body = sync_res.json()
        self.assertEqual(body["synced"], 1)
        self.assertEqual(body["counts"]["open"], 1)
        self.assertEqual(body["items"][0]["symbol"], "ENCUBE")
        self.assertEqual(body["items"][0]["gmp"], 215.0)

        # Update GMP and verify gmp_changes surface cleanly
        sample_shifted = [{**sample_synced[0], "gmp": 245.0}]
        async def fake_sync_shift(self_engine):
            self_engine.repo.replace_live_ipos(sample_shifted)
            return sample_shifted
        with patch("app.api.routes.ipo.LiveIPOSyncEngine.sync_live_ipos", new=fake_sync_shift):
            shifted_res = self.client.post("/api/v1/ipo/sync", headers=headers)
        self.assertEqual(shifted_res.status_code, 200)
        self.assertEqual(shifted_res.json()["items"][0]["gmp_change"], 30.0)
        self.assertEqual(len(shifted_res.json()["gmp_changes"]), 1)

        # Upcoming IPO & GMP alerts settings and manual send
        upd_alert = self.client.patch(
            "/api/v1/ipo/alerts",
            headers=headers,
            json={"ipo_alerts_enabled": True, "ipo_alert_email": "ipo.alerts@marketmitra.ai"},
        )
        self.assertEqual(upd_alert.status_code, 200)
        self.assertTrue(upd_alert.json()["ipo_alerts_enabled"])
        self.assertEqual(upd_alert.json()["gmp_changes_count"], 1)

        get_alert = self.client.get("/api/v1/ipo/alerts", headers=headers)
        self.assertEqual(get_alert.status_code, 200)
        self.assertEqual(get_alert.json()["ipo_alert_email"], "ipo.alerts@marketmitra.ai")

        send_alert = self.client.post("/api/v1/ipo/alerts/send-now", headers=headers, json={})
        self.assertEqual(send_alert.status_code, 200)
        self.assertEqual(send_alert.json()["status"], "sent")
        self.assertIn("ENCUBE", send_alert.json()["preview_text"])
        self.assertEqual(send_alert.json()["gmp_changes_count"], 1)


if __name__ == "__main__":
    unittest.main()
