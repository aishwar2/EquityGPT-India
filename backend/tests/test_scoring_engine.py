"""Unit tests for the quantitative AI Scoring & Recommendation Engine."""

from __future__ import annotations

import unittest

from app.services.scoring_engine import (
    compute_fundamental_score,
    compute_growth_score,
    compute_risk_score,
    compute_technical_score,
    score_stock,
)


class TestScoringEngine(unittest.TestCase):
    def setUp(self) -> None:
        self.strong_stock = {
            "ticker": "HAL",
            "sector": "Defence & Aerospace",
            "market_cap_category": "Large Cap",
            "cmp": 4385.0,
            "high_52w": 5200.0,
            "low_52w": 2738.0,
            "pe_ratio": 28.0,
            "sector_pe": 38.0,
            "roe": 28.9,
            "roce": 37.5,
            "debt_to_equity": 0.0,
            "promoter_holding": 71.6,
            "fii_holding": 12.0,
            "dii_holding": 10.0,
            "revenue_growth_yoy": 24.0,
            "profit_growth_yoy": 31.0,
            "rsi_14": 58.0,
            "dma_50": 4200.0,
            "dma_200": 3950.0,
            "beta": 0.85,
            "volume_ratio": 1.4,
        }
        self.weak_stock = {
            "ticker": "WEAKCO",
            "sector": "Consumer",
            "market_cap_category": "Small Cap",
            "cmp": 110.0,
            "high_52w": 240.0,
            "low_52w": 105.0,
            "pe_ratio": -5.0,
            "sector_pe": 25.0,
            "roe": 4.2,
            "roce": 6.0,
            "debt_to_equity": 2.4,
            "promoter_holding": 20.0,
            "fii_holding": 1.0,
            "dii_holding": 2.0,
            "revenue_growth_yoy": -3.0,
            "profit_growth_yoy": -10.0,
            "rsi_14": 28.0,
            "dma_50": 140.0,
            "dma_200": 165.0,
            "beta": 1.65,
            "volume_ratio": 0.8,
        }

    def test_strong_stock_achieves_buy_rating(self) -> None:
        result = score_stock(self.strong_stock)
        self.assertGreaterEqual(result.final_score, 76.0)
        self.assertEqual(result.rating, "Strong Buy")
        self.assertEqual(result.signal, "BUY")
        self.assertTrue(len(result.reasons) >= 3)

    def test_weak_stock_achieves_sell_or_reduce(self) -> None:
        result = score_stock(self.weak_stock)
        self.assertLess(result.final_score, 47.0)
        self.assertIn(result.rating, {"Reduce", "Sell"})
        self.assertEqual(result.signal, "SELL")
        self.assertIn(result.risk_level, {"Elevated", "High"})

    def test_individual_factor_bounds(self) -> None:
        f_score, _ = compute_fundamental_score(self.strong_stock)
        t_score, _ = compute_technical_score(self.strong_stock)
        g_score, _ = compute_growth_score(self.strong_stock)
        r_score, level, _ = compute_risk_score(self.strong_stock)
        for val in (f_score, t_score, g_score, r_score):
            self.assertGreaterEqual(val, 0.0)
            self.assertLessEqual(val, 100.0)
        self.assertEqual(level, "Low")

    def test_banking_leverage_handled_appropriately(self) -> None:
        bank = {
            **self.strong_stock,
            "ticker": "HDFCBANK",
            "sector": "Banking & Finance",
            "debt_to_equity": 1.25,
            "roe": 17.5,
            "roce": 8.0,
        }
        f_score, _ = compute_fundamental_score(bank)
        self.assertGreaterEqual(f_score, 60.0)


if __name__ == "__main__":
    unittest.main()
