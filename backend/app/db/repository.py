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

    def get_zerodha_session(self, user_id: int) -> dict[str, Any] | None:
        return self.db.execute_one(
            """
            SELECT broker_user_id, broker_user_name, encrypted_access_token, connected_at
            FROM broker_sessions WHERE user_id = ?
            """,
            (user_id,),
        )

    def save_zerodha_session(
        self,
        user_id: int,
        broker_user_id: str,
        broker_user_name: str,
        encrypted_access_token: str,
    ) -> None:
        self.db.execute_write(
            """
            INSERT INTO broker_sessions (
                user_id, broker_user_id, broker_user_name, encrypted_access_token, connected_at
            ) VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET
                broker_user_id = excluded.broker_user_id,
                broker_user_name = excluded.broker_user_name,
                encrypted_access_token = excluded.encrypted_access_token,
                connected_at = excluded.connected_at
            RETURNING id
            """,
            (user_id, broker_user_id, broker_user_name, encrypted_access_token, _now_iso()),
        )

    def delete_zerodha_session(self, user_id: int) -> None:
        self.db.execute_write("DELETE FROM broker_sessions WHERE user_id = ?", (user_id,))

    def create_user(
        self,
        email: str,
        full_name: str,
        hashed_password: str = "",
        auth_provider: str = "local",
        google_sub: str | None = None,
        preferred_model: str = "llama3.2",
        risk_profile: str = "moderate",
        is_active: bool = True,
        is_admin: bool = False,
        email_verified: bool = True,
    ) -> dict[str, Any]:
        active_val = True if self.db.is_postgres else 1
        inactive_val = False if self.db.is_postgres else 0
        user_id = self.db.execute_write(
            """
            INSERT INTO users (email, full_name, hashed_password, auth_provider, google_sub,
                               preferred_model, risk_profile, is_active, is_admin, email_verified, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                email.strip().lower(),
                full_name.strip(),
                hashed_password,
                auth_provider,
                google_sub,
                preferred_model,
                risk_profile,
                active_val if is_active else inactive_val,
                active_val if is_admin else inactive_val,
                active_val if email_verified else inactive_val,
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

    def upsert_registration_otp(
        self,
        *,
        email: str,
        full_name: str,
        hashed_password: str,
        otp_hash: str,
        expires_at: str,
    ) -> None:
        """Create or replace a pending email OTP verification request."""
        clean_email = email.strip().lower()
        self.db.execute_write("DELETE FROM registration_otps WHERE LOWER(email) = LOWER(?)", (clean_email,))
        self.db.execute_write(
            """
            INSERT INTO registration_otps (
                email, full_name, hashed_password, otp_hash, expires_at, attempts, created_at
            )
            VALUES (?, ?, ?, ?, ?, 0, ?)
            """,
            (clean_email, full_name.strip(), hashed_password, otp_hash, expires_at, _now_iso()),
        )

    def get_registration_otp(self, email: str) -> dict[str, Any] | None:
        return self.db.execute_one(
            "SELECT * FROM registration_otps WHERE LOWER(email) = LOWER(?)",
            (email.strip(),),
        )

    def increment_otp_attempts(self, email: str) -> None:
        self.db.execute_write(
            "UPDATE registration_otps SET attempts = attempts + 1 WHERE LOWER(email) = LOWER(?)",
            (email.strip(),),
        )

    def delete_registration_otp(self, email: str) -> None:
        self.db.execute_write(
            "DELETE FROM registration_otps WHERE LOWER(email) = LOWER(?)",
            (email.strip(),),
        )

    def list_users(self) -> list[dict[str, Any]]:
        """List all user accounts ordered with administrators first."""
        return self.db.execute_query(
            """
            SELECT id, email, full_name, auth_provider, preferred_model, risk_profile,
                   is_active, is_admin, email_verified, created_at
            FROM users
            ORDER BY is_admin DESC, id ASC
            """
        )

    def admin_update_user(
        self,
        user_id: int,
        *,
        full_name: str | None = None,
        preferred_model: str | None = None,
        risk_profile: str | None = None,
        is_active: bool | None = None,
        is_admin: bool | None = None,
        hashed_password: str | None = None,
    ) -> dict[str, Any] | None:
        """Update user attributes, status, role, or password from the admin panel."""
        user = self.get_user_by_id(user_id)
        if not user:
            return None

        active_flag = bool(user["is_active"]) if is_active is None else is_active
        admin_flag = bool(user.get("is_admin", False)) if is_admin is None else is_admin
        if not self.db.is_postgres:
            active_db: bool | int = 1 if active_flag else 0
            admin_db: bool | int = 1 if admin_flag else 0
        else:
            active_db = active_flag
            admin_db = admin_flag

        self.db.execute_write(
            """
            UPDATE users
            SET full_name = ?,
                preferred_model = ?,
                risk_profile = ?,
                is_active = ?,
                is_admin = ?,
                hashed_password = ?
            WHERE id = ?
            """,
            (
                full_name.strip() if full_name is not None else user["full_name"],
                preferred_model if preferred_model is not None else user["preferred_model"],
                risk_profile if risk_profile is not None else user["risk_profile"],
                active_db,
                admin_db,
                hashed_password if hashed_password is not None else user["hashed_password"],
                user_id,
            ),
        )
        return self.get_user_by_id(user_id)

    def delete_user(self, user_id: int) -> bool:
        """Delete a user along with their watchlists, holdings, and portfolios."""
        user = self.get_user_by_id(user_id)
        if not user:
            return False
        self.db.execute_write("DELETE FROM watchlists WHERE user_id = ?", (user_id,))
        portfolios = self.db.execute_query("SELECT id FROM portfolios WHERE user_id = ?", (user_id,))
        for p in portfolios:
            self.db.execute_write("DELETE FROM holdings WHERE portfolio_id = ?", (int(p["id"]),))
        self.db.execute_write("DELETE FROM portfolios WHERE user_id = ?", (user_id,))
        self.db.execute_write("DELETE FROM users WHERE id = ?", (user_id,))
        return True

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

    def update_user_profile_image(self, user_id: int, profile_image: str | None) -> dict[str, Any] | None:
        self.db.execute_write(
            "UPDATE users SET profile_image = ? WHERE id = ?",
            (profile_image, user_id),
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

    def delete_stock_by_ticker(self, ticker: str) -> dict[str, Any] | None:
        """Delete a tracked stock and its dependent financial/recommendation rows."""
        stock = self.get_stock_by_ticker(ticker)
        if not stock:
            return None
        stock_id = int(stock["id"])
        self.db.execute_write("DELETE FROM financials WHERE stock_id = ?", (stock_id,))
        self.db.execute_write("DELETE FROM recommendations WHERE stock_id = ?", (stock_id,))
        self.db.execute_write("DELETE FROM stocks WHERE id = ?", (stock_id,))
        return stock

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

    def upsert_stock_profile(
        self,
        stock_data: dict[str, Any],
        financials_rows: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        """Insert or update a stock/commodity profile and optional annual financials."""
        ticker = str(stock_data["ticker"]).strip().upper()
        existing = self.get_stock_by_ticker(ticker)
        now = _now_iso()
        if existing:
            self.db.execute_write(
                """
                UPDATE stocks
                SET name = ?, exchange = ?, sector = ?, industry = ?, market_cap_category = ?,
                    cmp = ?, prev_close = ?, day_change_pct = ?, high_52w = ?, low_52w = ?,
                    market_cap_cr = ?, pe_ratio = ?, sector_pe = ?, eps = ?, roe = ?, roce = ?,
                    debt_to_equity = ?, promoter_holding = ?, fii_holding = ?, dii_holding = ?,
                    revenue_growth_yoy = ?, profit_growth_yoy = ?, dividend_yield = ?,
                    rsi_14 = ?, dma_50 = ?, dma_200 = ?, beta = ?, volume_ratio = ?,
                    themes = ?, description = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    stock_data["name"],
                    stock_data["exchange"],
                    stock_data["sector"],
                    stock_data["industry"],
                    stock_data["market_cap_category"],
                    stock_data["cmp"],
                    stock_data["prev_close"],
                    stock_data["day_change_pct"],
                    stock_data["high_52w"],
                    stock_data["low_52w"],
                    stock_data["market_cap_cr"],
                    stock_data["pe_ratio"],
                    stock_data["sector_pe"],
                    stock_data["eps"],
                    stock_data["roe"],
                    stock_data["roce"],
                    stock_data["debt_to_equity"],
                    stock_data["promoter_holding"],
                    stock_data["fii_holding"],
                    stock_data["dii_holding"],
                    stock_data["revenue_growth_yoy"],
                    stock_data["profit_growth_yoy"],
                    stock_data["dividend_yield"],
                    stock_data["rsi_14"],
                    stock_data["dma_50"],
                    stock_data["dma_200"],
                    stock_data["beta"],
                    stock_data["volume_ratio"],
                    stock_data["themes"],
                    stock_data["description"],
                    now,
                    int(existing["id"]),
                ),
            )
            stock_id = int(existing["id"])
        else:
            stock_id = self.db.execute_write(
                """
                INSERT INTO stocks (
                    ticker, name, exchange, sector, industry, market_cap_category,
                    cmp, prev_close, day_change_pct, high_52w, low_52w,
                    market_cap_cr, pe_ratio, sector_pe, eps, roe, roce,
                    debt_to_equity, promoter_holding, fii_holding, dii_holding,
                    revenue_growth_yoy, profit_growth_yoy, dividend_yield,
                    rsi_14, dma_50, dma_200, beta, volume_ratio,
                    themes, description, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    ticker,
                    stock_data["name"],
                    stock_data["exchange"],
                    stock_data["sector"],
                    stock_data["industry"],
                    stock_data["market_cap_category"],
                    stock_data["cmp"],
                    stock_data["prev_close"],
                    stock_data["day_change_pct"],
                    stock_data["high_52w"],
                    stock_data["low_52w"],
                    stock_data["market_cap_cr"],
                    stock_data["pe_ratio"],
                    stock_data["sector_pe"],
                    stock_data["eps"],
                    stock_data["roe"],
                    stock_data["roce"],
                    stock_data["debt_to_equity"],
                    stock_data["promoter_holding"],
                    stock_data["fii_holding"],
                    stock_data["dii_holding"],
                    stock_data["revenue_growth_yoy"],
                    stock_data["profit_growth_yoy"],
                    stock_data["dividend_yield"],
                    stock_data["rsi_14"],
                    stock_data["dma_50"],
                    stock_data["dma_200"],
                    stock_data["beta"],
                    stock_data["volume_ratio"],
                    stock_data["themes"],
                    stock_data["description"],
                    now,
                ),
            )

        if financials_rows:
            self.db.execute_write("DELETE FROM financials WHERE stock_id = ?", (stock_id,))
            for row in financials_rows:
                self.db.execute_write(
                    """
                    INSERT INTO financials (
                        stock_id, fiscal_year, revenue_cr, ebitda_cr, net_profit_cr,
                        operating_margin_pct, eps, free_cash_flow_cr
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        stock_id,
                        row["fiscal_year"],
                        row["revenue_cr"],
                        row["ebitda_cr"],
                        row["net_profit_cr"],
                        row["operating_margin_pct"],
                        row["eps"],
                        row["free_cash_flow_cr"],
                    ),
                )

        saved = self.get_stock_by_id(stock_id) if hasattr(self, "get_stock_by_id") else self.get_stock_by_ticker(ticker)
        assert saved is not None
        return saved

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

    def list_portfolio_history(self, user_id: int) -> list[dict[str, Any]]:
        rows = self.db.execute_query(
            """
            SELECT snapshot_date, current_value, invested_amount, holdings_json
            FROM portfolio_history_snapshots
            WHERE user_id = ?
            ORDER BY snapshot_date ASC
            """,
            (user_id,),
        )
        for row in rows:
            row["holdings"] = json.loads(row.pop("holdings_json") or "[]")
        return rows

    def save_portfolio_history(
        self, user_id: int, snapshots: list[dict[str, Any]]
    ) -> list[dict[str, Any]]:
        for snapshot in snapshots:
            holdings_json = json.dumps(snapshot.get("holdings", []), separators=(",", ":"))
            self.db.execute_write(
                """
                INSERT INTO portfolio_history_snapshots (
                    user_id, snapshot_date, current_value, invested_amount, holdings_json
                )
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(user_id, snapshot_date) DO UPDATE SET
                    current_value = excluded.current_value,
                    invested_amount = excluded.invested_amount,
                    holdings_json = excluded.holdings_json
                """,
                (
                    user_id,
                    snapshot["snapshot_date"],
                    float(snapshot["current_value"]),
                    float(snapshot["invested_amount"]),
                    holdings_json,
                ),
            )
        self.db.execute_write(
            """
            DELETE FROM portfolio_history_snapshots
            WHERE user_id = ? AND snapshot_date NOT IN (
                SELECT snapshot_date FROM portfolio_history_snapshots
                WHERE user_id = ? ORDER BY snapshot_date DESC LIMIT 500
            )
            """,
            (user_id, user_id),
        )
        return self.list_portfolio_history(user_id)

    def list_tracked_mutual_funds(self, user_id: int) -> list[dict[str, Any]]:
        rows = self.db.execute_query(
            """
            SELECT fund_json FROM tracked_mutual_funds
            WHERE user_id = ? ORDER BY scheme_code ASC
            """,
            (user_id,),
        )
        return [json.loads(row["fund_json"]) for row in rows]

    def replace_tracked_mutual_funds(
        self, user_id: int, funds: list[dict[str, Any]]
    ) -> list[dict[str, Any]]:
        delete_sql = "DELETE FROM tracked_mutual_funds WHERE user_id = ?"
        insert_sql = """
            INSERT INTO tracked_mutual_funds (user_id, scheme_code, fund_json)
            VALUES (?, ?, ?)
        """
        params = [
            (user_id, fund["scheme_code"], json.dumps(fund, separators=(",", ":")))
            for fund in funds
        ]
        with self.db.connection() as conn:
            cursor = conn.cursor()
            if self.db.is_postgres:
                delete_sql = delete_sql.replace("?", "%s")
                insert_sql = insert_sql.replace("?", "%s")
            cursor.execute(delete_sql, (user_id,))
            if params:
                cursor.executemany(insert_sql, params)
            conn.commit()
        return self.list_tracked_mutual_funds(user_id)

    # ------------------------------------------------------------------
    # IPOs
    # ------------------------------------------------------------------
    def list_ipos(self, status: str | None = None) -> list[dict[str, Any]]:
        order_sql = (
            "ORDER BY CASE LOWER(status) WHEN 'open' THEN 0 WHEN 'upcoming' THEN 1 ELSE 2 END, "
            "close_date DESC, id ASC"
        )
        if status and status.lower() != "all":
            return self.db.execute_query(
                f"SELECT * FROM ipo WHERE LOWER(status) = LOWER(?) {order_sql}",
                (status.strip(),),
            )
        return self.db.execute_query(f"SELECT * FROM ipo {order_sql}")

    def upsert_ipo(self, ipo: dict[str, Any]) -> dict[str, Any] | None:
        """Insert or update an IPO record and return an alert event if upcoming or GMP changed."""
        symbol = str(ipo["symbol"]).strip().upper()
        company = str(ipo["company"]).strip()
        status = str(ipo.get("status") or "upcoming").strip().lower()
        new_gmp = float(ipo.get("gmp") or 0.0)
        price_max = float(ipo.get("issue_price_max") or 0.0)
        now = _now_iso()

        existing = self.db.execute_one(
            "SELECT id, status, gmp, prev_gmp, gmp_updated_at FROM ipo WHERE UPPER(symbol) = ? OR LOWER(company) = LOWER(?)",
            (symbol, company),
        )
        event: dict[str, Any] | None = None
        if existing:
            old_gmp = float(existing.get("gmp") or 0.0)
            old_status = str(existing.get("status") or "").lower()
            if abs(new_gmp - old_gmp) >= 0.01:
                prev_gmp = old_gmp
                gmp_updated_at = now
                event = {
                    "type": "gmp_change",
                    "symbol": symbol,
                    "company": company,
                    "status": status,
                    "old_gmp": old_gmp,
                    "new_gmp": new_gmp,
                    "issue_price_max": price_max,
                }
            else:
                prev_gmp = float(existing.get("prev_gmp") if existing.get("prev_gmp") is not None else old_gmp)
                gmp_updated_at = str(existing.get("gmp_updated_at") or "")
                if old_status != status and status == "open":
                    event = {
                        "type": "status_open",
                        "symbol": symbol,
                        "company": company,
                        "status": status,
                        "old_gmp": old_gmp,
                        "new_gmp": new_gmp,
                        "issue_price_max": price_max,
                    }
        else:
            prev_gmp = new_gmp
            gmp_updated_at = now
            if status in ("upcoming", "open"):
                event = {
                    "type": f"new_{status}",
                    "symbol": symbol,
                    "company": company,
                    "status": status,
                    "old_gmp": 0.0,
                    "new_gmp": new_gmp,
                    "issue_price_max": price_max,
                }

        params = (
            company,
            symbol,
            str(ipo.get("sector") or "Mainboard IPO").strip(),
            status,
            float(ipo.get("issue_price_min") or 0.0),
            price_max,
            max(int(ipo.get("lot_size") or 1), 1),
            float(ipo.get("issue_size_cr") or 0.0),
            new_gmp,
            prev_gmp,
            gmp_updated_at,
            float(ipo.get("qib_subscription") or 0.0),
            float(ipo.get("nii_subscription") or 0.0),
            float(ipo.get("retail_subscription") or 0.0),
            float(ipo.get("total_subscription") or 0.0),
            str(ipo.get("open_date") or "").strip(),
            str(ipo.get("close_date") or "").strip(),
            str(ipo.get("listing_date") or "TBD").strip(),
            str(ipo.get("fundamentals_note") or "").strip(),
        )
        if existing:
            self.db.execute_write(
                """
                UPDATE ipo
                SET company = ?, symbol = ?, sector = ?, status = ?,
                    issue_price_min = ?, issue_price_max = ?, lot_size = ?,
                    issue_size_cr = ?, gmp = ?, prev_gmp = ?, gmp_updated_at = ?,
                    qib_subscription = ?, nii_subscription = ?, retail_subscription = ?,
                    total_subscription = ?, open_date = ?, close_date = ?,
                    listing_date = ?, fundamentals_note = ?
                WHERE id = ?
                """,
                (*params, existing["id"]),
            )
        else:
            self.db.execute_write(
                """
                INSERT INTO ipo (
                    company, symbol, sector, status, issue_price_min, issue_price_max,
                    lot_size, issue_size_cr, gmp, prev_gmp, gmp_updated_at,
                    qib_subscription, nii_subscription, retail_subscription,
                    total_subscription, open_date, close_date, listing_date, fundamentals_note
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                params,
            )
        return event

    def replace_live_ipos_with_events(
        self, items: list[dict[str, Any]]
    ) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
        """Replace stale IPO rows with live items and return `(updated_rows, change_events)`."""
        if not items:
            return self.list_ipos(), []
        events: list[dict[str, Any]] = []
        for item in items:
            evt = self.upsert_ipo(item)
            if evt is not None:
                events.append(evt)
        live_symbols = tuple(sorted({str(i["symbol"]).strip().upper() for i in items if i.get("symbol")}))
        if live_symbols:
            placeholders = ", ".join("?" for _ in live_symbols)
            self.db.execute_write(
                f"DELETE FROM ipo WHERE UPPER(symbol) NOT IN ({placeholders})",
                live_symbols,
            )
        return self.list_ipos(), events

    def replace_live_ipos(self, items: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """Replace stale IPO rows with the latest live IPO feed and return updated rows."""
        rows, _ = self.replace_live_ipos_with_events(items)
        return rows

    # ------------------------------------------------------------------
    # Watchlist
    # ------------------------------------------------------------------
    def list_watchlist(self, user_id: int, exchange: str | None = None) -> list[dict[str, Any]]:
        exch = (exchange or "ALL").strip().upper()
        if exch in ("NSE", "BSE", "MCX"):
            return self.db.execute_query(
                """
                SELECT w.*, s.name, s.exchange, s.sector, s.cmp, s.prev_close, s.day_change_pct,
                       s.high_52w, s.low_52w, s.pe_ratio, s.roe, s.market_cap_cr
                FROM watchlists w
                JOIN stocks s ON UPPER(s.ticker) = UPPER(w.ticker)
                WHERE w.user_id = ? AND UPPER(s.exchange) = ?
                ORDER BY w.id DESC
                """,
                (user_id, exch),
            )
        return self.db.execute_query(
            """
            SELECT w.*, s.name, s.exchange, s.sector, s.cmp, s.prev_close, s.day_change_pct,
                   s.high_52w, s.low_52w, s.pe_ratio, s.roe, s.market_cap_cr
            FROM watchlists w
            JOIN stocks s ON UPPER(s.ticker) = UPPER(w.ticker)
            WHERE w.user_id = ?
            ORDER BY w.id DESC
            """,
            (user_id,),
        )

    def get_user_alert_settings(self, user_id: int) -> dict[str, Any] | None:
        return self.db.execute_one(
            """
            SELECT id, email, full_name, eod_alerts_enabled, alert_email,
                   alert_send_time_ist, last_eod_alert_date
            FROM users
            WHERE id = ?
            """,
            (user_id,),
        )

    def update_user_alert_settings(
        self,
        user_id: int,
        *,
        eod_alerts_enabled: bool,
        alert_email: str,
        alert_send_time_ist: str,
    ) -> dict[str, Any] | None:
        enabled_val: bool | int = eod_alerts_enabled if self.db.is_postgres else (1 if eod_alerts_enabled else 0)
        self.db.execute_write(
            """
            UPDATE users
            SET eod_alerts_enabled = ?, alert_email = ?, alert_send_time_ist = ?
            WHERE id = ?
            """,
            (enabled_val, alert_email.strip().lower(), alert_send_time_ist.strip(), user_id),
        )
        return self.get_user_alert_settings(user_id)

    def mark_eod_alert_sent(self, user_id: int, date_ist: str) -> None:
        self.db.execute_write(
            "UPDATE users SET last_eod_alert_date = ? WHERE id = ?",
            (date_ist, user_id),
        )

    def list_users_for_eod_alerts(self) -> list[dict[str, Any]]:
        flag_cond = "eod_alerts_enabled = TRUE AND is_active = TRUE" if self.db.is_postgres else "eod_alerts_enabled = 1 AND is_active = 1"
        return self.db.execute_query(
            f"""
            SELECT id, email, full_name, eod_alerts_enabled, alert_email,
                   alert_send_time_ist, last_eod_alert_date
            FROM users
            WHERE {flag_cond} AND alert_email != ''
            """
        )

    def get_user_ipo_alert_settings(self, user_id: int) -> dict[str, Any] | None:
        return self.db.execute_one(
            """
            SELECT id, email, full_name, alert_email,
                   ipo_alerts_enabled, ipo_alert_email,
                   last_ipo_alert_digest, last_ipo_alert_at
            FROM users
            WHERE id = ?
            """,
            (user_id,),
        )

    def update_user_ipo_alert_settings(
        self,
        user_id: int,
        *,
        ipo_alerts_enabled: bool,
        ipo_alert_email: str,
    ) -> dict[str, Any] | None:
        enabled_val: bool | int = ipo_alerts_enabled if self.db.is_postgres else (1 if ipo_alerts_enabled else 0)
        self.db.execute_write(
            """
            UPDATE users
            SET ipo_alerts_enabled = ?, ipo_alert_email = ?
            WHERE id = ?
            """,
            (enabled_val, ipo_alert_email.strip().lower(), user_id),
        )
        return self.get_user_ipo_alert_settings(user_id)

    def mark_ipo_alert_sent(self, user_id: int, digest: str, sent_at: str) -> None:
        self.db.execute_write(
            "UPDATE users SET last_ipo_alert_digest = ?, last_ipo_alert_at = ? WHERE id = ?",
            (digest, sent_at, user_id),
        )

    def list_users_for_ipo_alerts(self) -> list[dict[str, Any]]:
        flag_cond = "ipo_alerts_enabled = TRUE AND is_active = TRUE" if self.db.is_postgres else "ipo_alerts_enabled = 1 AND is_active = 1"
        return self.db.execute_query(
            f"""
            SELECT id, email, full_name, alert_email,
                   ipo_alerts_enabled, ipo_alert_email,
                   last_ipo_alert_digest, last_ipo_alert_at
            FROM users
            WHERE {flag_cond} AND (ipo_alert_email != '' OR alert_email != '')
            """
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
        self,
        source: str | None = None,
        sentiment: str | None = None,
        ticker: str | None = None,
        limit: int = 30,
        published_after: str | None = None,
        search: str | None = None,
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
        if search and search.strip():
            like = f"%{search.strip().lower()}%"
            clauses.append(
                "(LOWER(title) LIKE ? OR LOWER(raw_summary) LIKE ? OR LOWER(ai_summary) LIKE ? OR LOWER(related_tickers) LIKE ?)"
            )
            params.extend([like, like, like, like])
        if published_after:
            clauses.append("published_at LIKE '20__-%' AND published_at >= ?")
            params.append(published_after)

        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        params.append(limit)
        return self.db.execute_query(
            f"SELECT * FROM market_news {where} ORDER BY published_at DESC, id DESC LIMIT ?",
            tuple(params),
        )

    def prune_old_news(self, before_iso: str) -> int:
        """Remove non-ISO legacy rows and news items published before `before_iso`."""
        return self.db.execute_write(
            "DELETE FROM market_news WHERE published_at NOT LIKE '20__-%' OR published_at < ?",
            (before_iso,),
        )

    # ------------------------------------------------------------------
    # System Settings (SMTP Configuration)
    # ------------------------------------------------------------------
    def get_smtp_settings(self) -> dict[str, Any] | None:
        row = self.db.execute_one(
            "SELECT value_json FROM system_settings WHERE setting_key = ?",
            ("smtp_config",),
        )
        if not row:
            return None
        try:
            data = json.loads(str(row["value_json"]))
            return data if isinstance(data, dict) else None
        except Exception:
            return None

    def upsert_smtp_settings(self, config: dict[str, Any]) -> dict[str, Any]:
        payload_json = json.dumps(config)
        now = _now_iso()
        existing = self.get_smtp_settings()
        if existing is not None:
            self.db.execute_write(
                "UPDATE system_settings SET value_json = ?, updated_at = ? WHERE setting_key = ?",
                (payload_json, now, "smtp_config"),
            )
        else:
            self.db.execute_write(
                "INSERT INTO system_settings (setting_key, value_json, updated_at) VALUES (?, ?, ?)",
                ("smtp_config", payload_json, now),
            )
        return config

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
