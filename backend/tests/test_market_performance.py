from __future__ import annotations

import unittest

from app.services.alert_service import build_watchlist_eod_report
from app.services.email_service import _build_watchlist_eod_html
from app.services.market_performance import (
    calculate_ten_session_performance,
    portfolio_top_market_movers,
)


class MarketPerformanceTests(unittest.TestCase):
    def test_ten_session_return_uses_eleven_actual_daily_closes(self) -> None:
        history = [
            {"date": f"2025-01-{day:02d}", "close": 100 + (day - 1)}
            for day in range(1, 12)
        ]

        result = calculate_ten_session_performance(
            {"ticker": "TEST", "name": "Test Ltd", "exchange": "NSE"},
            history,
        )

        self.assertIsNotNone(result)
        assert result is not None
        self.assertEqual(result["start_date"], "2025-01-01")
        self.assertEqual(result["end_date"], "2025-01-11")
        self.assertEqual(result["change_pct"], 10.0)

    def test_ten_session_return_is_unavailable_without_eleven_closes(self) -> None:
        history = [{"date": f"2025-01-{day:02d}", "close": 100} for day in range(1, 11)]
        self.assertIsNone(
            calculate_ten_session_performance({"ticker": "TEST"}, history)
        )

    def test_portfolio_alerts_include_only_holdings_inside_market_top_twenty(self) -> None:
        stocks = [
            {"ticker": f"STOCK{index}", "day_change_pct": 30 - index}
            for index in range(25)
        ]
        stocks.extend(
            {"ticker": f"LOSS{index}", "day_change_pct": -1 - index}
            for index in range(25)
        )

        alerts = portfolio_top_market_movers(
            [{"ticker": "STOCK19"}, {"ticker": "STOCK20"}, {"ticker": "LOSS19"}],
            stocks,
        )

        self.assertEqual([item["ticker"] for item in alerts["gainers"]], ["STOCK19"])
        self.assertEqual([item["ticker"] for item in alerts["losers"]], ["LOSS19"])
        self.assertEqual(alerts["gainers"][0]["market_rank"], 20)

    def test_eod_report_includes_portfolio_top_twenty_alerts_without_watchlist(self) -> None:
        alerts = {
            "gainers": [{
                "ticker": "TEST",
                "market_rank": 3,
                "day_change_pct": 8.5,
            }],
            "losers": [],
        }
        report = build_watchlist_eod_report(
            user={"full_name": "Aishwar", "email": "investor@example.com"},
            items=[],
            report_date_ist="2025-01-11",
            portfolio_mover_alerts=alerts,
        )

        self.assertIn("Portfolio holdings in today's market top 20", report)
        self.assertIn("Gainers #3: TEST +8.50%", report)
        html_report = _build_watchlist_eod_html(
            recipient_name="Aishwar",
            report_date_ist="2025-01-11",
            items=[],
            portfolio_mover_alerts=alerts,
        )
        self.assertIn("Portfolio mover alerts", html_report)
        self.assertIn("TEST", html_report)


if __name__ == "__main__":
    unittest.main()
