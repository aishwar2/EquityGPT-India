"""Parameterized data-access repository for all 9 MarketMitra AI tables."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from typing import Any

from app.db.session import DatabaseManager, get_db


def _now_iso() -> str:
    return datetime.now(UTC).isoformat()


class MarketRepository:
    """Clean, SQL-injection-safe repository encapsulating all database operations."""

    def __init__(self, db: DatabaseManager | None = None) -> None:
        self.db = db or get_db()

    # ------------------------------------------------------------------
    # Users
    # ------------------------------------------------------------------
    def get_user_by_email(self, email: str) -> dict[str, Any] | None:
        return self.db.execute_one("SELECT * FROM users WHERE LOWER(email) = LOWER(?)", (email.strip(),))

    def get_user_by_id(self, user_id: int) -> dict[str, Any] | None:
        return self.db.execute_one("SELECT * FROM users WHERE id = ?", (user_id,))

    def create_user(
        self,
        email: str,
        full_name: str,
        hashed_password: str = "",
        auth_provider: str = "local",
        google_sub: str | None = None,
        preferred_model: str = "llama3.2",
        risk_profile: str = "moderate",
    ) -> dict[str, Any]:
        user_id = self.db.execute_write(
            """
            INSERT INTO users (email, full_name, hashed_password, auth_provider, google_sub,
                               preferred_model, risk_profile, is_active, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                email.strip().lower(),
                full_name.strip(),
                hashed_password,
                auth_provider,
                google_sub,
                preferred_model,
                risk_profile,
                1,
                _now_iso(),
            ),
        )
        # Create a default portfolio for every new user
        self.db.execute_write(
            "INSERT INTO portfolios (user_id, name, description, created_at) VALUES (?, ?, ?, ?)",
            (user_id, "Core India Equity", "Primary long-term NSE/BSE portfolio", _now_iso()),
        )
        user = self.get_user_by_id(user_id)
        assert user is not None
        return user

    def update_user_preferences(
        self, user_id: int, preferred_model: str | None = None, risk_profile: str | None = None, full_name: str | None = None
    ) -> dict[str, Any] | None:
        user = self.get_user_by_id(user_id)
        if not user:
            return None
        new_model = preferred_model or user["preferred_model"]
        new_risk = risk_profile or user["risk_profile"]
        new_name = full_name or user["full_name"]
        self.db.execute_write(
            "UPDATE users SET preferred_model = ?, risk_profile = ?, full_name = ? WHERE id = ?",
            (new_model, new_risk, new_name, user_id),
        )
        return self.get_user_by_id(user_id)

    # ------------------------------------------------------------------
    # Stocks & Financials
    # ------------------------------------------------------------------
    def list_stocks(self, search: str | None = None, sector: str | None = None, limit: int = 100) -> list[dict[str, Any]]:
        clauses: list[str] = []
        params: list[Any] = []
        if search:
            like = f"%{search.strip().upper()}%"
            clauses.append("(UPPER(ticker) LIKE ? OR UPPER(name) LIKE ? OR UPPER(sector) LIKE ? OR UPPER(themes) LIKE ?)")
            params.extend([like, like, like, like])
        if sector and sector.lower() != "all":
            clauses.append("LOWER(sector) = LOWER(?)")
            params.append(sector.strip())

        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        params.append(limit)
        return self.db.execute_query(
            f"SELECT * FROM stocks {where} ORDER BY market_cap_cr DESC LIMIT ?",
            tuple(params),
        )

    def get_stock_by_ticker(self, ticker: str) -> dict[str, Any] | None:
        return self.db.execute_one("SELECT * FROM stocks WHERE UPPER(ticker) = UPPER(?)", (ticker.strip(),))

    def get_financials(self, stock_id: int) -> list[dict[str, Any]]:
        return self.db.execute_query(
            "SELECT * FROM financials WHERE stock_id = ? ORDER BY fiscal_year ASC",
            (stock_id,),
        )

    def list_sectors(self) -> list[str]:
        rows = self.db.execute_query("SELECT DISTINCT sector FROM stocks ORDER BY sector ASC")
        return [r["sector"] for r in rows]

    def update_stock_live_metrics(
        self,
        ticker: str,
        *,
        cmp: float,
        prev_close: float,
        day_change_pct: float,
        high_52w: float,
        low_52w: float,
        dma_50: float,
        dma_200: float,
        rsi_14: float,
        volume_ratio: float,
    ) -> dict[str, Any] | None:
        self.db.execute_write(
            """
            UPDATE stocks
            SET cmp = ?, prev_close = ?, day_change_pct = ?, high_52w = ?, low_52w = ?,
                dma_50 = ?, dma_200 = ?, rsi_14 = ?, volume_ratio = ?, updated_at = ?
            WHERE UPPER(ticker) = UPPER(?)
            """,
            (
                cmp,
                prev_close,
                day_change_pct,
                high_52w,
                low_52w,
                dma_50,
                dma_200,
                rsi_14,
                volume_ratio,
                _now_iso(),
                ticker.strip(),
            ),
        )
        return self.get_stock_by_ticker(ticker)

    # ------------------------------------------------------------------
    # Recommendations
    # ------------------------------------------------------------------
    def upsert_recommendation(
        self,
        stock_id: int,
        ticker: str,
        fundamental_score: float,
        technical_score: float,
        growth_score: float,
        risk_score: float,
        final_score: float,
        rating: str,
        signal: str,
        reasons: list[str],
    ) -> dict[str, Any]:
        existing = self.db.execute_one("SELECT id FROM recommendations WHERE UPPER(ticker) = UPPER(?)", (ticker,))
        reasons_json = json.dumps(reasons)
        now = _now_iso()
        if existing:
            self.db.execute_write(
                """
                UPDATE recommendations
                SET fundamental_score = ?, technical_score = ?, growth_score = ?, risk_score = ?,
                    final_score = ?, rating = ?, signal = ?, reasons_json = ?, created_at = ?
                WHERE id = ?
                """,
                (
                    fundamental_score,
                    technical_score,
                    growth_score,
                    risk_score,
                    final_score,
                    rating,
                    signal,
                    reasons_json,
                    now,
                    existing["id"],
                ),
            )
            row_id = existing["id"]
        else:
            row_id = self.db.execute_write(
                """
                INSERT INTO recommendations
                (stock_id, ticker, fundamental_score, technical_score, growth_score, risk_score,
                 final_score, rating, signal, reasons_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    stock_id,
                    ticker.upper(),
                    fundamental_score,
                    technical_score,
                    growth_score,
                    risk_score,
                    final_score,
                    rating,
                    signal,
                    reasons_json,
                    now,
                ),
            )
        rec = self.db.execute_one("SELECT * FROM recommendations WHERE id = ?", (row_id,))
        assert rec is not None
        rec["reasons"] = json.loads(rec["reasons_json"])
        return rec

    def list_recommendations(self, rating: str | None = None, limit: int = 50) -> list[dict[str, Any]]:
        if rating:
            rows = self.db.execute_query(
                """
                SELECT r.*, s.name, s.sector, s.cmp, s.day_change_pct, s.pe_ratio, s.roe, s.market_cap_cr
                FROM recommendations r
                JOIN stocks s ON s.id = r.stock_id
                WHERE LOWER(r.rating) = LOWER(?)
                ORDER BY r.final_score DESC
                LIMIT ?
                """,
                (rating, limit),
            )
        else:
            rows = self.db.execute_query(
                """
                SELECT r.*, s.name, s.sector, s.cmp, s.day_change_pct, s.pe_ratio, s.roe, s.market_cap_cr
                FROM recommendations r
                JOIN stocks s ON s.id = r.stock_id
                ORDER BY r.final_score DESC
                LIMIT ?
                """,
                (limit,),
            )
        for row in rows:
            row["reasons"] = json.loads(row["reasons_json"])
        return rows

    # ------------------------------------------------------------------
    # Portfolios & Holdings
    # ------------------------------------------------------------------
    def get_or_create_default_portfolio(self, user_id: int) -> dict[str, Any]:
        portfolio = self.db.execute_one(
            "SELECT * FROM portfolios WHERE user_id = ? ORDER BY id ASC LIMIT 1",
            (user_id,),
        )
        if portfolio:
            return portfolio
        pid = self.db.execute_write(
            "INSERT INTO portfolios (user_id, name, description, created_at) VALUES (?, ?, ?, ?)",
            (user_id, "Core India Equity", "Primary long-term NSE/BSE portfolio", _now_iso()),
        )
        created = self.db.execute_one("SELECT * FROM portfolios WHERE id = ?", (pid,))
        assert created is not None
        return created

    def get_portfolio_holdings(self, portfolio_id: int) -> list[dict[str, Any]]:
        return self.db.execute_query(
            "SELECT * FROM holdings WHERE portfolio_id = ? ORDER BY id ASC",
            (portfolio_id,),
        )

    def replace_portfolio_holdings(self, portfolio_id: int, items: list[dict[str, Any]]) -> list[dict[str, Any]]:
        self.db.execute_write("DELETE FROM holdings WHERE portfolio_id = ?", (portfolio_id,))
        now = _now_iso()
        for item in items:
            self.db.execute_write(
                "INSERT INTO holdings (portfolio_id, ticker, quantity, buy_price, added_at) VALUES (?, ?, ?, ?, ?)",
                (portfolio_id, item["ticker"].upper(), float(item["quantity"]), float(item["buy_price"]), now),
            )
        return self.get_portfolio_holdings(portfolio_id)

    def add_holding(self, portfolio_id: int, ticker: str, quantity: float, buy_price: float) -> list[dict[str, Any]]:
        existing = self.db.execute_one(
            "SELECT * FROM holdings WHERE portfolio_id = ? AND UPPER(ticker) = UPPER(?)",
            (portfolio_id, ticker),
        )
        if existing:
            total_qty = existing["quantity"] + quantity
            weighted_avg = (
                (existing["quantity"] * existing["buy_price"] + quantity * buy_price) / total_qty
                if total_qty > 0
                else buy_price
            )
            self.db.execute_write(
                "UPDATE holdings SET quantity = ?, buy_price = ? WHERE id = ?",
                (total_qty, round(weighted_avg, 2), existing["id"]),
            )
        else:
            self.db.execute_write(
                "INSERT INTO holdings (portfolio_id, ticker, quantity, buy_price, added_at) VALUES (?, ?, ?, ?, ?)",
                (portfolio_id, ticker.upper(), quantity, buy_price, _now_iso()),
            )
        return self.get_portfolio_holdings(portfolio_id)

    def remove_holding(self, portfolio_id: int, ticker: str) -> list[dict[str, Any]]:
        self.db.execute_write(
            "DELETE FROM holdings WHERE portfolio_id = ? AND UPPER(ticker) = UPPER(?)",
            (portfolio_id, ticker),
        )
        return self.get_portfolio_holdings(portfolio_id)

    # ------------------------------------------------------------------
    # IPOs
    # ------------------------------------------------------------------
    def list_ipos(self, status: str | None = None) -> list[dict[str, Any]]:
        if status and status.lower() != "all":
            return self.db.execute_query(
                "SELECT * FROM ipo WHERE LOWER(status) = LOWER(?) ORDER BY id ASC",
                (status.strip(),),
            )
        return self.db.execute_query("SELECT * FROM ipo ORDER BY id ASC")

    # ------------------------------------------------------------------
    # Watchlist
    # ------------------------------------------------------------------
    def list_watchlist(self, user_id: int) -> list[dict[str, Any]]:
        return self.db.execute_query(
            """
            SELECT w.*, s.name, s.sector, s.cmp, s.prev_close, s.day_change_pct,
                   s.high_52w, s.low_52w, s.pe_ratio, s.roe, s.market_cap_cr
            FROM watchlists w
            JOIN stocks s ON UPPER(s.ticker) = UPPER(w.ticker)
            WHERE w.user_id = ?
            ORDER BY w.id DESC
            """,
            (user_id,),
        )

    def add_to_watchlist(
        self, user_id: int, ticker: str, target_price: float | None = None, notes: str = ""
    ) -> list[dict[str, Any]]:
        existing = self.db.execute_one(
            "SELECT id FROM watchlists WHERE user_id = ? AND UPPER(ticker) = UPPER(?)",
            (user_id, ticker),
        )
        if existing:
            self.db.execute_write(
                "UPDATE watchlists SET target_price = ?, notes = ? WHERE id = ?",
                (target_price, notes, existing["id"]),
            )
        else:
            self.db.execute_write(
                "INSERT INTO watchlists (user_id, ticker, target_price, notes, created_at) VALUES (?, ?, ?, ?, ?)",
                (user_id, ticker.upper(), target_price, notes, _now_iso()),
            )
        return self.list_watchlist(user_id)

    def remove_from_watchlist(self, user_id: int, ticker: str) -> list[dict[str, Any]]:
        self.db.execute_write(
            "DELETE FROM watchlists WHERE user_id = ? AND UPPER(ticker) = UPPER(?)",
            (user_id, ticker),
        )
        return self.list_watchlist(user_id)

    # ------------------------------------------------------------------
    # Market News
    # ------------------------------------------------------------------
    def list_news(
        self, source: str | None = None, sentiment: str | None = None, ticker: str | None = None, limit: int = 30
    ) -> list[dict[str, Any]]:
        clauses: list[str] = []
        params: list[Any] = []
        if source and source.lower() != "all":
            clauses.append("LOWER(source) = LOWER(?)")
            params.append(source.strip())
        if sentiment and sentiment.lower() != "all":
            clauses.append("LOWER(sentiment) = LOWER(?)")
            params.append(sentiment.strip())
        if ticker:
            clauses.append("UPPER(related_tickers) LIKE ?")
            params.append(f"%{ticker.strip().upper()}%")

        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        params.append(limit)
        return self.db.execute_query(
            f"SELECT * FROM market_news {where} ORDER BY published_at DESC, id DESC LIMIT ?",
            tuple(params),
        )

    def upsert_news_item(self, item: dict[str, Any]) -> bool:
        """Insert a news item if its title does not already exist. Returns True if inserted."""
        existing = self.db.execute_one(
            "SELECT id FROM market_news WHERE LOWER(title) = LOWER(?)",
            (item["title"].strip(),),
        )
        if existing:
            return False
        self.db.execute_write(
            """
            INSERT INTO market_news (
                title, source, url, raw_summary, ai_summary,
                sentiment, sentiment_score, related_tickers, published_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                item["title"].strip(),
                item["source"].strip(),
                item["url"].strip(),
                item["raw_summary"].strip(),
                item["ai_summary"].strip(),
                item["sentiment"],
                float(item.get("sentiment_score", 0.0)),
                item.get("related_tickers", ""),
                item.get("published_at") or _now_iso(),
            ),
        )
        return True
