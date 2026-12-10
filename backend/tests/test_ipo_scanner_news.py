"""Unit tests for IPO Risk Engine, Market Scanner Engine, and News Sentiment Engine."""

from __future__ import annotations

import asyncio
import json
import unittest

from unittest.mock import patch

import httpx

from app.db.repository import MarketRepository
from app.db.seed import SEED_IPOS, SEED_STOCKS, seed_database
from app.db.session import DatabaseManager
from app.services.email_service import (
    build_marketmitra_logo_png,
    send_ipo_gmp_alert_email,
    send_registration_otp_email,
    send_smtp_test_email,
    send_watchlist_eod_alert_email,
)
from app.services.ipo_alert_service import run_ipo_gmp_alerts
from app.services.ipo_engine import (
    LiveIPOSyncEngine,
    are_stored_ipos_relevant,
    compute_ipo_status,
    evaluate_ipo,
    parse_bid_lot,
    parse_ipowatch_gmp,
    parse_nse_date,
    parse_price_range,
)
from app.services.news_engine import classify_sentiment, summarize_news_item
from app.services.scanner_engine import build_scanner_advisory, compute_circuit_limits, scan_stocks


class TestIpoScannerNews(unittest.TestCase):
    def setUp(self) -> None:
        self.stocks = []
        for s in SEED_STOCKS:
            row = dict(s)
            row["day_change_pct"] = round(((s["cmp"] - s["prev_close"]) / s["prev_close"]) * 100.0, 2)
            self.stocks.append(row)

    def test_ipo_risk_classification(self) -> None:
        evaluated = {ipo["symbol"]: evaluate_ipo(ipo) for ipo in SEED_IPOS}
        self.assertEqual(evaluated["NSDL"]["ipo_rating"], "Low Risk")
        self.assertEqual(evaluated["NSDL"]["should_apply"], "Apply")
        self.assertEqual(evaluated["NSDL"]["ipo_nature"], "Bullish / High Conviction")
        self.assertEqual(evaluated["NSDL"]["lot_price"], evaluated["NSDL"]["min_investment"])
        self.assertGreater(evaluated["NSDL"]["estimated_profit_per_lot"], 0)
        self.assertGreater(evaluated["NSDL"]["gmp_pct"], 20.0)
        self.assertEqual(evaluated["NSDL"]["allotment_chance"], "Low")
        self.assertEqual(evaluated["ATHER"]["ipo_rating"], "High Risk")
        self.assertEqual(evaluated["ATHER"]["should_apply"], "Avoid")
        self.assertEqual(evaluated["ATHER"]["ipo_nature"], "Cautious / Volatile")
        self.assertEqual(evaluated["ATHER"]["allotment_chance"], "Medium")
        self.assertEqual(evaluated["LGEINDIA"]["allotment_chance"], "High")
        self.assertIn(evaluated["ZEPTO"]["ipo_rating"], {"Medium Risk", "High Risk"})
        self.assertGreater(evaluated["NSDL"]["estimated_listing_gain_per_lot"], 0)

        low_sub = evaluate_ipo(
            {
                "company": "Calm Infra Ltd",
                "symbol": "CALM",
                "sector": "NSE Mainboard",
                "status": "open",
                "issue_price_min": 100.0,
                "issue_price_max": 100.0,
                "lot_size": 100,
                "issue_size_cr": 1200.0,
                "gmp": 5.0,
                "retail_subscription": 1.4,
                "total_subscription": 1.5,
            }
        )
        self.assertEqual(low_sub["allotment_chance"], "High")
        self.assertAlmostEqual(low_sub["allotment_probability_pct"], 71.4, places=1)

    def test_scanner_presets_and_filters(self) -> None:
        growth = scan_stocks(self.stocks, preset="growth")
        self.assertTrue(all(s["revenue_growth_yoy"] >= 15.0 or s["profit_growth_yoy"] >= 20.0 for s in growth))

        value = scan_stocks(self.stocks, preset="value")
        self.assertTrue(all(s["pe_ratio"] <= 26.0 and s["roe"] >= 13.0 for s in value))

        dividend = scan_stocks(self.stocks, preset="dividend")
        self.assertTrue(dividend[0]["dividend_yield"] >= dividend[-1]["dividend_yield"])

        under500 = scan_stocks(self.stocks, max_cmp=500.0, max_debt_equity=0.5)
        self.assertTrue(all(s["cmp"] <= 500.0 and s["debt_to_equity"] <= 0.5 for s in under500))
        self.assertTrue(all("lower_circuit" in s and "upper_circuit" in s for s in under500))

        advisory = build_scanner_advisory(self.stocks)
        self.assertEqual(len(advisory["buy_picks"]), 20)
        self.assertEqual(len(advisory["sell_fast_picks"]), 20)
        for pick in advisory["buy_picks"]:
            self.assertLess(pick["lower_circuit"], pick["prev_close"])
            self.assertGreater(pick["upper_circuit"], pick["prev_close"])
        mcx_ckt = compute_circuit_limits({"cmp": 75000.0, "prev_close": 74000.0, "exchange": "MCX"})
        self.assertEqual(mcx_ckt["circuit_band_pct"], 6.0)

    def test_news_sentiment_classification_and_summary(self) -> None:
        s1, score1 = classify_sentiment("HAL wins strong defence order and beats profit growth")
        self.assertEqual(s1, "Bullish")
        self.assertGreater(score1, 0.2)

        s2, score2 = classify_sentiment("Margin pressure and decline leads to downgrade")
        self.assertEqual(s2, "Bearish")
        self.assertLess(score2, -0.2)

        s3, _ = classify_sentiment("Board schedules quarterly investor meeting next Tuesday")
        self.assertEqual(s3, "Neutral")

        summary = summarize_news_item("Headline", "A" * 240)
        self.assertLessEqual(len(summary), 185)
        self.assertTrue(summary.endswith("..."))

    def test_live_ipo_parsers_and_sync(self) -> None:
        self.assertEqual(parse_nse_date("07-Dec-2026"), "2026-12-07")
        self.assertEqual(parse_nse_date("02-DEC-2026"), "2026-12-02")
        self.assertEqual(parse_price_range("Rs 625 to Rs.657"), (625.0, 657.0))
        self.assertEqual(parse_bid_lot("22 Equity Shares and in multiples thereof", 657.0), 22)
        self.assertEqual(
            compute_ipo_status("2026-12-03", "2026-12-07", today_ist="2026-12-07"),
            "open",
        )
        self.assertEqual(
            compute_ipo_status("2026-12-08", "2026-12-10", today_ist="2026-12-07"),
            "upcoming",
        )
        self.assertEqual(
            compute_ipo_status("2026-12-01", "2026-12-04", today_ist="2026-12-07"),
            "closed",
        )

        gmp_html = """
        <table>
          <tr><th>IPO NAME</th><th>IPO GMP</th><th>TREND</th><th>PRICE</th><th>%</th><th>DATE</th><th>TYPE</th><th>STATUS</th><th>UPDATED</th></tr>
          <tr><td>Encube Ethicals</td><td>+₹215</td><td>↑</td><td>₹625 - ₹657</td><td>+32.72%</td><td>3 Dec - 7 Dec</td><td>Mainboard</td><td>Open</td><td>7 Dec 2026</td></tr>
          <tr><td>Travelstack Tech</td><td>-₹15</td><td>↓</td><td>₹166 - ₹175</td><td>-8.57%</td><td>4 Dec - 8 Dec</td><td>Mainboard</td><td>Open</td><td>7 Dec 2026</td></tr>
        </table>
        """
        gmp_map = parse_ipowatch_gmp(gmp_html)
        self.assertEqual(gmp_map["encube ethicals"]["gmp"], 215.0)
        self.assertEqual(gmp_map["travelstack tech"]["gmp"], -15.0)

        def handler(request: httpx.Request) -> httpx.Response:
            url = str(request.url)
            if "ipo-current-issue" in url:
                return httpx.Response(
                    200,
                    json=[
                        {
                            "companyName": "Encube Ethicals Limited",
                            "symbol": "ENCUBE",
                            "series": "EQ",
                            "issueStartDate": "03-Dec-2026",
                            "issueEndDate": "07-Dec-2026",
                            "issuePrice": "Rs 625 to Rs.657",
                            "issueSize": "31747742",
                            "issueType": "Offer for Sale",
                            "noOfTime": "14.04",
                        }
                    ],
                )
            if "all-upcoming-issues" in url:
                return httpx.Response(
                    200,
                    json=[
                        {
                            "companyName": "Mehta Hitech Industries Limited",
                            "symbol": "MEHTAHITEC",
                            "series": "Equity",
                            "issueStartDate": "08-Dec-2026",
                            "issueEndDate": "10-Dec-2026",
                            "issuePrice": "Rs.225 to Rs.240",
                            "issueSize": "6396000",
                            "issueType": "Fresh Issue",
                        }
                    ],
                )
            if "public-past-issues" in url:
                return httpx.Response(
                    200,
                    json=[
                        {
                            "company": "Monomark Engineering (India) Limited",
                            "symbol": "MONOMARK",
                            "securityType": "Equity",
                            "ipoStartDate": "02-DEC-2026",
                            "ipoEndDate": "04-DEC-2026",
                            "listingDate": "09-DEC-2026",
                            "priceRange": "Rs.60 to Rs.65",
                            "issueType": "Fresh Issue",
                        }
                    ],
                )
            if "ipo-detail" in url and "ENCUBE" in url:
                return httpx.Response(
                    200,
                    json={
                        "issueInfo": {
                            "dataList": [
                                {"title": "Bid Lot", "value": "22 Equity Shares and in multiples thereof"},
                                {"title": "Issue Size", "value": "aggregating up to Rs. 28,300 million"},
                            ]
                        },
                        "bidDetails": [
                            {"srNo": "1", "category": "Qualified Institutional Buyers(QIBs)", "noOfTime": "16.27"},
                            {"srNo": "2", "category": "Non Institutional Investors", "noOfTime": "36.25"},
                            {"srNo": "3", "category": "Retail Individual Investors(RIIs)", "noOfTime": "3.35"},
                            {"srNo": None, "category": "Total", "noOfTime": "14.04"},
                        ],
                    },
                )
            if "ipowatch.in" in url:
                return httpx.Response(200, text=gmp_html)
            if url.rstrip("/") == "https://www.nseindia.com":
                return httpx.Response(200, text="ok")
            return httpx.Response(200, json={})

        db = DatabaseManager("sqlite:///:memory:")
        seed_database(db)
        repo = MarketRepository(db)

        async def run_sync() -> list[dict]:
            async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
                return await LiveIPOSyncEngine(repo).sync_live_ipos(client=client)

        synced = asyncio.run(run_sync())
        self.assertEqual(len(synced), 3)
        rows = {r["symbol"]: r for r in repo.list_ipos()}
        self.assertNotIn("SWIGGY", rows)
        self.assertIn("ENCUBE", rows)
        self.assertEqual(rows["ENCUBE"]["gmp"], 215.0)
        self.assertEqual(rows["ENCUBE"]["lot_size"], 22)
        self.assertEqual(rows["ENCUBE"]["issue_size_cr"], 2830.0)
        self.assertEqual(rows["ENCUBE"]["qib_subscription"], 16.27)
        self.assertIn("MEHTAHITEC", rows)
        self.assertIn("MONOMARK", rows)

    def test_ipo_gmp_change_detection_and_alerts(self) -> None:
        db = DatabaseManager("sqlite:///:memory:")
        seed_database(db)
        repo = MarketRepository(db)
        user = repo.get_user_by_email("aishwar")
        assert user is not None
        repo.update_user_ipo_alert_settings(
            int(user["id"]),
            ipo_alerts_enabled=True,
            ipo_alert_email="alerts.test@marketmitra.ai",
        )

        # First live sync -> detects upcoming/open IPOs and notifies subscribed user once
        initial_rows, initial_events = repo.replace_live_ipos_with_events(
            [
                {
                    "company": "Mehta Hitech Industries Limited",
                    "symbol": "MEHTAHITEC",
                    "sector": "NSE Mainboard",
                    "status": "upcoming",
                    "issue_price_min": 225.0,
                    "issue_price_max": 240.0,
                    "lot_size": 60,
                    "issue_size_cr": 153.5,
                    "gmp": 20.0,
                    "open_date": "2026-12-08",
                    "close_date": "2026-12-10",
                    "listing_date": "2026-12-14",
                }
            ]
        )
        self.assertEqual(len(initial_rows), 1)
        self.assertTrue(any(e["type"] == "new_upcoming" for e in initial_events))
        sent_first = run_ipo_gmp_alerts(repo, events=initial_events)
        self.assertEqual(sent_first, 1)

        # Repeated identical sync -> no duplicate alert
        _, repeat_events = repo.replace_live_ipos_with_events(
            [
                {
                    "company": "Mehta Hitech Industries Limited",
                    "symbol": "MEHTAHITEC",
                    "sector": "NSE Mainboard",
                    "status": "upcoming",
                    "issue_price_min": 225.0,
                    "issue_price_max": 240.0,
                    "lot_size": 60,
                    "issue_size_cr": 153.5,
                    "gmp": 20.0,
                    "open_date": "2026-12-08",
                    "close_date": "2026-12-10",
                    "listing_date": "2026-12-14",
                }
            ]
        )
        self.assertEqual(repeat_events, [])
        self.assertEqual(run_ipo_gmp_alerts(repo, events=repeat_events), 0)

        # GMP changes from 20 -> 42 -> records prev_gmp, triggers gmp_change event & sends alert
        updated_rows, gmp_events = repo.replace_live_ipos_with_events(
            [
                {
                    "company": "Mehta Hitech Industries Limited",
                    "symbol": "MEHTAHITEC",
                    "sector": "NSE Mainboard",
                    "status": "upcoming",
                    "issue_price_min": 225.0,
                    "issue_price_max": 240.0,
                    "lot_size": 60,
                    "issue_size_cr": 153.5,
                    "gmp": 42.0,
                    "open_date": "2026-12-08",
                    "close_date": "2026-12-10",
                    "listing_date": "2026-12-14",
                }
            ]
        )
        self.assertEqual(updated_rows[0]["prev_gmp"], 20.0)
        self.assertEqual(evaluate_ipo(updated_rows[0])["gmp_change"], 22.0)
        self.assertEqual(gmp_events[0]["type"], "gmp_change")
        self.assertEqual(run_ipo_gmp_alerts(repo, events=gmp_events), 1)

    def test_html_emails_contain_logo_copyable_otp_and_allotment(self) -> None:
        png_bytes = build_marketmitra_logo_png()
        self.assertTrue(png_bytes.startswith(b"\x89PNG\r\n\x1a\n"))

        captured_messages = []

        def fake_deliver(_cfg, msg):
            captured_messages.append(msg)

        fake_cfg = {
            "smtp_host": "smtp.example.com",
            "smtp_port": 587,
            "smtp_user": "alerts@marketmitra.ai",
            "smtp_password": "secret",
            "smtp_from": "alerts@marketmitra.ai",
            "smtp_use_tls": True,
            "source": "env",
        }

        with (
            patch("app.services.email_service.resolve_smtp_config", return_value=fake_cfg),
            patch("app.services.email_service._deliver_smtp_message", side_effect=fake_deliver),
        ):
            otp_res = send_registration_otp_email("user@example.com", "Aarav Mehta", "482913")
            self.assertEqual(otp_res["delivery"], "smtp")

            evaluated_ipos = [evaluate_ipo(i) for i in SEED_IPOS[:3]]
            ipo_res = send_ipo_gmp_alert_email(
                to_email="user@example.com",
                recipient_name="Aarav Mehta",
                report_date_ist="2026-12-08",
                report_body="IPO Snapshot",
                ipos=evaluated_ipos,
                events=[{"type": "gmp_change", "company": "NSDL", "symbol": "NSDL", "old_gmp": 160, "new_gmp": 185}],
            )
            self.assertEqual(ipo_res["delivery"], "smtp")

            eod_res = send_watchlist_eod_alert_email(
                to_email="user@example.com",
                recipient_name="Aarav Mehta",
                report_date_ist="2026-12-08",
                report_body="Watchlist Breakdown:",
                items=[
                    {
                        "ticker": "RELIANCE",
                        "exchange": "NSE",
                        "cmp": 1300.0,
                        "day_change": 15.0,
                        "day_change_pct": 1.17,
                        "ai_rating": "Buy",
                        "ai_score": 78.0,
                        "target_price": 1400.0,
                    }
                ],
            )
            self.assertEqual(eod_res["delivery"], "smtp")

            test_res = send_smtp_test_email("user@example.com")
            self.assertEqual(test_res["status"], "sent")

        self.assertEqual(len(captured_messages), 4)
        otp_raw = captured_messages[0].as_string()
        self.assertIn("cid:marketmitra-logo", otp_raw)
        self.assertIn("482913", otp_raw)
        self.assertIn("font-size:42px", otp_raw)
        self.assertIn("user-select:all", otp_raw)
        self.assertIn("image/png", otp_raw)

        ipo_raw = captured_messages[1].as_string()
        self.assertIn("cid:marketmitra-logo", ipo_raw)
        self.assertIn("Allotment Chances:", ipo_raw)

        eod_raw = captured_messages[2].as_string()
        self.assertIn("cid:marketmitra-logo", eod_raw)
        self.assertIn("RELIANCE", eod_raw)

        smtp_raw = captured_messages[3].as_string()
        self.assertIn("SMTP Email Delivery Active", smtp_raw)

    def test_ipo_rsc_payload_debt_filtering_and_relevance_check(self) -> None:
        rsc_obj = json.dumps(
            {
                "id": 2042,
                "slug": "lalbaba-engineering-ipo-details",
                "name": "Lalbaba Engineering",
                "abbr": "LALBABA",
                "type": "Mainboard",
                "issueStatus": "Upcoming",
                "sector": "Engineering &amp; Steel",
                "issuePrice": 422,
                "priceBand": "₹400.00 - ₹422.00",
                "lotSize": "35 shares",
                "issueSize": "967.00 Cr",
                "openDate": "10 Dec 2026",
                "closeDate": "14 Dec 2026",
                "listingDate": "18 Dec 2026",
                "gmp": 50.5,
                "gmpGL": "↑",
                "subDisplay": "—",
            }
        )
        rsc_html = f'<script>self.__next_f.push([1,{json.dumps(rsc_obj)}])</script>'
        gmp_map = parse_ipowatch_gmp(rsc_html)
        self.assertIn("lalbaba engineering", gmp_map)
        self.assertEqual(gmp_map["lalbaba engineering"]["gmp"], 50.5)
        self.assertEqual(gmp_map["lalbaba engineering"]["sector"], "Engineering & Steel")
        self.assertEqual(gmp_map["lalbaba engineering"]["issue_size_cr"], 967.0)

        # Relevance check flags seed IPOs as stale and accepts current real-world IPOs
        self.assertFalse(are_stored_ipos_relevant(SEED_IPOS, today_ist="2026-12-09"))
        self.assertTrue(
            are_stored_ipos_relevant(
                [
                    {
                        "symbol": "LALBABA",
                        "status": "upcoming",
                        "open_date": "2026-12-10",
                        "close_date": "2026-12-14",
                    }
                ],
                today_ist="2026-12-09",
            )
        )

        # Debt/NCD issues from NSE must be filtered out while real Equity issues remain
        def handler(request: httpx.Request) -> httpx.Response:
            url = str(request.url)
            if "ipo-current-issue" in url:
                return httpx.Response(
                    200,
                    json=[
                        {
                            "companyName": "Adani Enterprises Limited",
                            "symbol": "AELNCD4",
                            "series": "DEBT",
                            "segment": "Debt",
                            "issueStartDate": "09-Dec-2026",
                            "issueEndDate": "22-Dec-2026",
                            "issuePrice": "Rs.1000",
                        }
                    ],
                )
            if "all-upcoming-issues" in url:
                return httpx.Response(
                    200,
                    json=[
                        {
                            "companyName": "Lalbaba Engineering Limited",
                            "symbol": "LALBABA",
                            "series": "Equity",
                            "issueStartDate": "10-Dec-2026",
                            "issueEndDate": "14-Dec-2026",
                            "issuePrice": "Rs.400 to Rs.422",
                            "issueType": "Fresh Issue",
                        }
                    ],
                )
            if "public-past-issues" in url:
                return httpx.Response(200, json=[])
            if "ipowatch.in" in url:
                return httpx.Response(200, text=rsc_html)
            if url.rstrip("/") == "https://www.nseindia.com":
                return httpx.Response(200, text="ok")
            return httpx.Response(200, json={})

        db = DatabaseManager("sqlite:///:memory:")
        seed_database(db)
        repo = MarketRepository(db)

        async def run_sync() -> list[dict]:
            async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
                return await LiveIPOSyncEngine(repo).sync_live_ipos(client=client)

        synced = asyncio.run(run_sync())
        symbols = {r["symbol"]: r for r in synced}
        self.assertNotIn("AELNCD4", symbols)
        self.assertIn("LALBABA", symbols)
        self.assertEqual(symbols["LALBABA"]["gmp"], 50.5)
        self.assertEqual(symbols["LALBABA"]["sector"], "Engineering & Steel")
        self.assertEqual(symbols["LALBABA"]["issue_size_cr"], 967.0)


if __name__ == "__main__":
    unittest.main()
