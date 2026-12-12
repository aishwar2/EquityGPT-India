"""Persistence tests for account-scoped portfolio history and mutual funds."""

from __future__ import annotations

import unittest

from app.db.repository import MarketRepository
from app.db.session import DatabaseManager


class TestPortfolioPersistence(unittest.TestCase):
    def setUp(self) -> None:
        self.db = DatabaseManager("sqlite:///:memory:")
        self.db.init_schema()
        self.repo = MarketRepository(self.db)
        self.user_a = int(self.repo.create_user("a@example.test", "User A")["id"])
        self.user_b = int(self.repo.create_user("b@example.test", "User B")["id"])

    def test_history_is_upserted_and_isolated_by_user(self) -> None:
        first = {
            "snapshot_date": "2026-03-20",
            "current_value": 1000,
            "invested_amount": 900,
            "holdings": [{"ticker": "TCS", "cmp": 100, "current_value": 1000, "quantity": 10}],
        }
        updated = {**first, "current_value": 1100}
        self.repo.save_portfolio_history(self.user_a, [first])
        self.repo.save_portfolio_history(self.user_a, [updated])
        self.repo.save_portfolio_history(
            self.user_b,
            [{**first, "current_value": 2000, "holdings": []}],
        )

        history_a = self.repo.list_portfolio_history(self.user_a)
        history_b = self.repo.list_portfolio_history(self.user_b)
        self.assertEqual(len(history_a), 1)
        self.assertEqual(history_a[0]["current_value"], 1100)
        self.assertEqual(history_a[0]["holdings"][0]["ticker"], "TCS")
        self.assertEqual(history_b[0]["current_value"], 2000)

    def test_tracked_funds_are_replaced_and_isolated_by_user(self) -> None:
        fund = {
            "scheme_code": 123,
            "scheme_name": "Example Equity Fund",
            "category": "Equity",
            "units": 10,
            "invested_amount": 1000,
            "average_nav": 100,
            "latest_nav": 110,
            "investments": [],
            "unattributed_invested_amount": 0,
            "sip_monthly_amount": None,
            "sip_day": None,
        }
        other_fund = {**fund, "scheme_code": 456, "scheme_name": "Other Fund"}
        self.repo.replace_tracked_mutual_funds(self.user_a, [fund, other_fund])
        self.repo.replace_tracked_mutual_funds(self.user_a, [fund])
        self.repo.replace_tracked_mutual_funds(self.user_b, [other_fund])

        self.assertEqual(self.repo.list_tracked_mutual_funds(self.user_a), [fund])
        self.assertEqual(self.repo.list_tracked_mutual_funds(self.user_b), [other_fund])


if __name__ == "__main__":
    unittest.main()
