"""Unit tests for the Portfolio CSV Parser and Analytics Engine."""

from __future__ import annotations

import unittest

from app.db.seed import SEED_STOCKS
from app.services.portfolio_engine import analyze_portfolio, parse_portfolio_csv


class TestPortfolioEngine(unittest.TestCase):
    def setUp(self) -> None:
        self.stock_lookup = {}
        for s in SEED_STOCKS:
            item = dict(s)
            item["day_change_pct"] = round(((s["cmp"] - s["prev_close"]) / s["prev_close"]) * 100.0, 2)
            self.stock_lookup[s["ticker"]] = item

    def test_parse_valid_csv_and_merge_duplicates(self) -> None:
        csv_text = "Ticker,Qty,BuyPrice\nRELIANCE,10,1200\nRELIANCE,10,1300\nTCS,5,3500\n"
        parsed = parse_portfolio_csv(csv_text)
        self.assertEqual(len(parsed), 2)
        rel = next(x for x in parsed if x["ticker"] == "RELIANCE")
        self.assertEqual(rel["quantity"], 20.0)
        self.assertEqual(rel["buy_price"], 1250.0)

        # Broker export headers, BOM, currency symbol, and TSV delimiter
        broker_tsv = "\ufeffSymbol\tQuantity\tAvg. Cost\nANLON\t45657\t₹12.96\nOPTIEMUS.NS\t2805\t370.97\n"
        parsed_tsv = parse_portfolio_csv(broker_tsv)
        self.assertEqual(len(parsed_tsv), 2)
        self.assertEqual(parsed_tsv[0]["ticker"], "ANLON")
        self.assertEqual(parsed_tsv[0]["buy_price"], 12.96)
        self.assertEqual(parsed_tsv[1]["ticker"], "OPTIEMUS")

    def test_parse_invalid_csv_raises_value_error(self) -> None:
        with self.assertRaises(ValueError):
            parse_portfolio_csv("")
        with self.assertRaises(ValueError):
            parse_portfolio_csv("Name,Shares\nRELIANCE,10")
        with self.assertRaises(ValueError):
            parse_portfolio_csv("Ticker,Qty,BuyPrice\nRELIANCE,-5,1000")

    def test_analyze_portfolio_metrics_and_overexposure(self) -> None:
        holdings = [
            {"ticker": "RELIANCE", "quantity": 100, "buy_price": 1100.0},
            {"ticker": "TCS", "quantity": 5, "buy_price": 3600.0},
        ]
        result = analyze_portfolio(holdings, self.stock_lookup)
        self.assertGreater(result["current_value"], result["total_invested"])
        self.assertGreater(result["total_pnl"], 0.0)
        self.assertGreater(result["diversification_score"], 0.0)
        self.assertTrue(any("concentration" in a.lower() for a in result["overexposure_alerts"]))
        self.assertEqual(len(result["monthly_pnl"]), 12)
        self.assertIn("day_pnl", result["holdings"][0])
        self.assertEqual(result["holdings"][0]["market_cap_category"], "Large Cap")
        self.assertEqual(result["holdings"][0]["beta"], self.stock_lookup["RELIANCE"]["beta"])
        monthly_total = sum(m["net_pnl"] for m in result["monthly_pnl"])
        self.assertAlmostEqual(monthly_total, result["total_pnl"], delta=2.0)

    def test_analyze_empty_portfolio(self) -> None:
        result = analyze_portfolio([], self.stock_lookup)
        self.assertEqual(result["current_value"], 0.0)
        self.assertEqual(result["holdings"], [])
        self.assertTrue(len(result["suggestions"]) >= 1)

    def test_generic_sector_metadata_uses_known_ticker_sector_fallbacks(self) -> None:
        holdings = [
            {"ticker": "OPTIEMUS", "quantity": 10, "buy_price": 100.0},
            {"ticker": "SUNFLAG", "quantity": 10, "buy_price": 100.0},
        ]
        lookup = {
            ticker: {
                "ticker": ticker,
                "name": ticker,
                "sector": "Indian Equities",
                "cmp": 110.0,
                "prev_close": 105.0,
            }
            for ticker in ("OPTIEMUS", "SUNFLAG")
        }

        result = analyze_portfolio(holdings, lookup)

        sectors = {item["sector"] for item in result["holdings"]}
        self.assertEqual(sectors, {"Telecom & Electronics", "Metals & Mining"})
        self.assertEqual(len(result["sector_allocation"]), 2)


if __name__ == "__main__":
    unittest.main()
