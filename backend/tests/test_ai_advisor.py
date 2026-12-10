"""Tests for the Database-Grounded AI Advisor Service."""

from __future__ import annotations

import asyncio
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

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

        nuclear = self._ask("Analyse nuclear stocks in India")
        self.assertIn("Nuclear", nuclear["reply"])
        self.assertTrue(
            any(t in nuclear["referenced_tickers"] for t in ("NTPC", "BHEL", "MTARTECH", "LT", "TATAPOWER"))
        )

    def test_compare_tcs_vs_infosys(self) -> None:
        res = self._ask("Compare TCS vs Infosys")
        self.assertIn("TCS", res["reply"])
        self.assertIn("INFY", res["reply"])
        self.assertIn("| Metric |", res["reply"])

    def test_ipo_and_portfolio_context_query(self) -> None:
        user = self.repo.get_user_by_email("aishwar")
        res = self._ask("Which upcoming or open IPO should I track?", user_id=user["id"] if user else None)
        self.assertIn("NSDL", res["reply"])
        self.assertIn(EDUCATIONAL_DISCLAIMER, res["reply"])

    def test_empty_message_rejected(self) -> None:
        with self.assertRaises(ValueError):
            self._ask("   ")

    def test_portfolio_diagnostics_and_gemini_integration(self) -> None:
        user = self.repo.get_user_by_email("aishwar")
        uid = user["id"] if user else None
        port_res = self._ask("Review my portfolio profit, loss and risk", user_id=uid)
        self.assertIn("Portfolio Diagnostics", port_res["reply"])
        self.assertIn(EDUCATIONAL_DISCLAIMER, port_res["reply"])

        fake_response = MagicMock()
        fake_response.status_code = 200
        fake_response.json.return_value = {
            "candidates": [
                {
                    "content": {
                        "parts": [
                            {
                                "text": "### Institutional View on TCS\n- Strong ROE and low debt."
                            }
                        ]
                    }
                }
            ]
        }
        fake_client = MagicMock()
        fake_client.post = AsyncMock(return_value=fake_response)
        fake_client.__aenter__ = AsyncMock(return_value=fake_client)
        fake_client.__aexit__ = AsyncMock(return_value=None)

        fake_settings = SimpleNamespace(
            gemini_api_key="test-gemini-key",
            gemini_model="gemini-3.5-flash-lite",
            gemini_timeout_seconds=10.0,
            ollama_base_url="http://localhost:11434",
            ollama_default_model="llama3.2",
            ollama_timeout_seconds=1.0,
        )
        with (
            patch("app.services.ai_advisor.get_settings", return_value=fake_settings),
            patch("app.services.ai_advisor.httpx.AsyncClient", return_value=fake_client),
        ):
            gem_res = asyncio.run(
                self.advisor.ask(
                    "What about its ROE?",
                    model="gemini",
                    user_id=uid,
                    history=[{"role": "user", "content": "Analyze TCS"}],
                )
            )
        self.assertEqual(gem_res["model"], "gemini")
        self.assertEqual(gem_res["engine"], "gemini:gemini-3.5-flash-lite")
        self.assertIn("Institutional View on TCS", gem_res["reply"])
        self.assertIn("TCS", gem_res["referenced_tickers"])
        self.assertIn(EDUCATIONAL_DISCLAIMER, gem_res["reply"])


if __name__ == "__main__":
    unittest.main()
