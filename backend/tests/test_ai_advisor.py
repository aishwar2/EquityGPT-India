"""Tests for the Database-Grounded AI Advisor Service."""

from __future__ import annotations

import asyncio
import unittest

from app.db.repository import MarketRepository
from app.db.seed import seed_database
from app.db.session import DatabaseManager
from app.services.ai_advisor import AIAdvisorService, EDUCATIONAL_DISCLAIMER


class TestAIAdvisor(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.db = DatabaseManager("sqlite:///:memory:")
        seed_database(cls.db)
        cls.repo = MarketRepository(cls.db)
        cls.advisor = AIAdvisorService(cls.repo)

    def _ask(self, msg: str, model: str = "llama3.2", user_id: int | None = None) -> dict:
        return asyncio.run(self.advisor.ask(msg, model=model, user_id=user_id))

    def test_single_stock_tata_motors_query(self) -> None:
        res = self._ask("Should I buy Tata Motors?")
        self.assertIn("TATAMOTORS", res["referenced_tickers"])
        self.assertIn("Tata Motors", res["reply"])
        self.assertIn(EDUCATIONAL_DISCLAIMER, res["reply"])

    def test_stocks_under_500_query(self) -> None:
        res = self._ask("Suggest stocks under ₹500")
        self.assertIn("500", res["reply"])
        self.assertTrue(any(t in res["referenced_tickers"] for t in ("BEL", "ITC", "NTPC", "COALINDIA")))
        self.assertEqual(res["disclaimer"], EDUCATIONAL_DISCLAIMER)

    def test_defence_and_railway_theme_queries(self) -> None:
        defence = self._ask("Best defence stocks", model="qwen2.5")
        self.assertEqual(defence["model"], "qwen2.5")
        self.assertTrue(any(t in defence["referenced_tickers"] for t in ("HAL", "BEL", "MAZDOCK")))

        railway = self._ask("Best railway stocks")
        self.assertTrue(any(t in railway["referenced_tickers"] for t in ("RVNL", "IRCTC", "IRFC")))

    def test_compare_tcs_vs_infosys(self) -> None:
        res = self._ask("Compare TCS vs Infosys")
        self.assertIn("TCS", res["reply"])
        self.assertIn("INFY", res["reply"])
        self.assertIn("| Metric |", res["reply"])

    def test_ipo_and_portfolio_context_query(self) -> None:
        demo = self.repo.get_user_by_email("demo@marketmitra.ai")
        res = self._ask("Which upcoming or open IPO should I track?", user_id=demo["id"] if demo else None)
        self.assertIn("NSDL", res["reply"])
        self.assertIn(EDUCATIONAL_DISCLAIMER, res["reply"])

    def test_empty_message_rejected(self) -> None:
        with self.assertRaises(ValueError):
            self._ask("   ")


if __name__ == "__main__":
    unittest.main()
