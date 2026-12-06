"""Unit tests for IPO Risk Engine, Market Scanner Engine, and News Sentiment Engine."""

from __future__ import annotations

import unittest

from app.db.seed import SEED_IPOS, SEED_STOCKS
from app.services.ipo_engine import evaluate_ipo
from app.services.news_engine import classify_sentiment, summarize_news_item
from app.services.scanner_engine import scan_stocks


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
        self.assertGreater(evaluated["NSDL"]["gmp_pct"], 20.0)
        self.assertEqual(evaluated["ATHER"]["ipo_rating"], "High Risk")
        self.assertIn(evaluated["ZEPTO"]["ipo_rating"], {"Medium Risk", "High Risk"})

    def test_scanner_presets_and_filters(self) -> None:
        growth = scan_stocks(self.stocks, preset="growth")
        self.assertTrue(all(s["revenue_growth_yoy"] >= 15.0 or s["profit_growth_yoy"] >= 20.0 for s in growth))

        value = scan_stocks(self.stocks, preset="value")
        self.assertTrue(all(s["pe_ratio"] <= 26.0 and s["roe"] >= 13.0 for s in value))

        dividend = scan_stocks(self.stocks, preset="dividend")
        self.assertTrue(dividend[0]["dividend_yield"] >= dividend[-1]["dividend_yield"])

        under500 = scan_stocks(self.stocks, max_cmp=500.0, max_debt_equity=0.5)
        self.assertTrue(all(s["cmp"] <= 500.0 and s["debt_to_equity"] <= 0.5 for s in under500))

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


if __name__ == "__main__":
    unittest.main()
