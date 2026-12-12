"""Database connection manager supporting PostgreSQL (production) and SQLite (local/test)."""

from __future__ import annotations

import sqlite3
import threading
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator

from app.core.config import get_settings

SQLITE_SCHEMA_SQL = """
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    hashed_password TEXT NOT NULL DEFAULT '',
    auth_provider TEXT NOT NULL DEFAULT 'local',
    google_sub TEXT UNIQUE,
    preferred_model TEXT NOT NULL DEFAULT 'llama3.2',
    risk_profile TEXT NOT NULL DEFAULT 'moderate',
    profile_image TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    is_admin INTEGER NOT NULL DEFAULT 0,
    email_verified INTEGER NOT NULL DEFAULT 1,
    eod_alerts_enabled INTEGER NOT NULL DEFAULT 0,
    alert_email TEXT NOT NULL DEFAULT '',
    alert_send_time_ist TEXT NOT NULL DEFAULT '15:45',
    last_eod_alert_date TEXT NOT NULL DEFAULT '',
    ipo_alerts_enabled INTEGER NOT NULL DEFAULT 0,
    ipo_alert_email TEXT NOT NULL DEFAULT '',
    last_ipo_alert_digest TEXT NOT NULL DEFAULT '',
    last_ipo_alert_at TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS stocks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticker TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    exchange TEXT NOT NULL DEFAULT 'NSE',
    sector TEXT NOT NULL,
    industry TEXT NOT NULL DEFAULT '',
    market_cap_category TEXT NOT NULL DEFAULT 'Large Cap',
    cmp REAL NOT NULL,
    prev_close REAL NOT NULL,
    day_change_pct REAL NOT NULL DEFAULT 0.0,
    high_52w REAL NOT NULL,
    low_52w REAL NOT NULL,
    market_cap_cr REAL NOT NULL,
    pe_ratio REAL NOT NULL,
    sector_pe REAL NOT NULL DEFAULT 24.0,
    eps REAL NOT NULL,
    roe REAL NOT NULL,
    roce REAL NOT NULL,
    debt_to_equity REAL NOT NULL,
    promoter_holding REAL NOT NULL,
    fii_holding REAL NOT NULL,
    dii_holding REAL NOT NULL,
    revenue_growth_yoy REAL NOT NULL,
    profit_growth_yoy REAL NOT NULL,
    dividend_yield REAL NOT NULL DEFAULT 0.0,
    rsi_14 REAL NOT NULL DEFAULT 55.0,
    dma_50 REAL NOT NULL DEFAULT 0.0,
    dma_200 REAL NOT NULL DEFAULT 0.0,
    beta REAL NOT NULL DEFAULT 1.0,
    volume_ratio REAL NOT NULL DEFAULT 1.0,
    themes TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_stocks_sector ON stocks(sector);
CREATE INDEX IF NOT EXISTS idx_stocks_mcap_cat ON stocks(market_cap_category);

CREATE TABLE IF NOT EXISTS financials (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    stock_id INTEGER NOT NULL REFERENCES stocks(id) ON DELETE CASCADE,
    fiscal_year TEXT NOT NULL,
    revenue_cr REAL NOT NULL,
    ebitda_cr REAL NOT NULL,
    net_profit_cr REAL NOT NULL,
    operating_margin_pct REAL NOT NULL,
    eps REAL NOT NULL,
    free_cash_flow_cr REAL NOT NULL DEFAULT 0.0
);

CREATE INDEX IF NOT EXISTS idx_financials_stock_id ON financials(stock_id);

CREATE TABLE IF NOT EXISTS portfolios (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL DEFAULT 'Primary Portfolio',
    description TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_portfolios_user_id ON portfolios(user_id);

CREATE TABLE IF NOT EXISTS holdings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    portfolio_id INTEGER NOT NULL REFERENCES portfolios(id) ON DELETE CASCADE,
    ticker TEXT NOT NULL,
    quantity REAL NOT NULL,
    buy_price REAL NOT NULL,
    added_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_holdings_portfolio_id ON holdings(portfolio_id);
CREATE INDEX IF NOT EXISTS idx_holdings_ticker ON holdings(ticker);

CREATE TABLE IF NOT EXISTS portfolio_history_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    snapshot_date TEXT NOT NULL,
    current_value REAL NOT NULL,
    invested_amount REAL NOT NULL,
    holdings_json TEXT NOT NULL DEFAULT '[]',
    UNIQUE(user_id, snapshot_date)
);

CREATE INDEX IF NOT EXISTS idx_portfolio_history_user_date
    ON portfolio_history_snapshots(user_id, snapshot_date);

CREATE TABLE IF NOT EXISTS tracked_mutual_funds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    scheme_code INTEGER NOT NULL,
    fund_json TEXT NOT NULL,
    UNIQUE(user_id, scheme_code)
);

CREATE INDEX IF NOT EXISTS idx_tracked_funds_user
    ON tracked_mutual_funds(user_id);

CREATE TABLE IF NOT EXISTS ipo (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company TEXT NOT NULL UNIQUE,
    symbol TEXT NOT NULL,
    sector TEXT NOT NULL,
    status TEXT NOT NULL,
    issue_price_min REAL NOT NULL,
    issue_price_max REAL NOT NULL,
    lot_size INTEGER NOT NULL,
    issue_size_cr REAL NOT NULL,
    gmp REAL NOT NULL DEFAULT 0.0,
    prev_gmp REAL NOT NULL DEFAULT 0.0,
    gmp_updated_at TEXT NOT NULL DEFAULT '',
    qib_subscription REAL NOT NULL DEFAULT 0.0,
    nii_subscription REAL NOT NULL DEFAULT 0.0,
    retail_subscription REAL NOT NULL DEFAULT 0.0,
    total_subscription REAL NOT NULL DEFAULT 0.0,
    open_date TEXT NOT NULL,
    close_date TEXT NOT NULL,
    listing_date TEXT NOT NULL,
    fundamentals_note TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_ipo_status ON ipo(status);

CREATE TABLE IF NOT EXISTS watchlists (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    ticker TEXT NOT NULL,
    target_price REAL,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    UNIQUE(user_id, ticker)
);

CREATE INDEX IF NOT EXISTS idx_watchlists_user_id ON watchlists(user_id);

CREATE TABLE IF NOT EXISTS recommendations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    stock_id INTEGER NOT NULL REFERENCES stocks(id) ON DELETE CASCADE,
    ticker TEXT NOT NULL,
    fundamental_score REAL NOT NULL,
    technical_score REAL NOT NULL,
    growth_score REAL NOT NULL,
    risk_score REAL NOT NULL,
    final_score REAL NOT NULL,
    rating TEXT NOT NULL,
    signal TEXT NOT NULL,
    reasons_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_recommendations_ticker ON recommendations(ticker);

CREATE TABLE IF NOT EXISTS market_news (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    source TEXT NOT NULL,
    url TEXT NOT NULL,
    raw_summary TEXT NOT NULL,
    ai_summary TEXT NOT NULL,
    sentiment TEXT NOT NULL,
    sentiment_score REAL NOT NULL DEFAULT 0.0,
    related_tickers TEXT NOT NULL DEFAULT '',
    published_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_market_news_source ON market_news(source);
CREATE INDEX IF NOT EXISTS idx_market_news_sentiment ON market_news(sentiment);

CREATE TABLE IF NOT EXISTS registration_otps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    hashed_password TEXT NOT NULL,
    otp_hash TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS system_settings (
    setting_key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS broker_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    broker_user_id TEXT NOT NULL,
    broker_user_name TEXT NOT NULL,
    encrypted_access_token TEXT NOT NULL,
    connected_at TEXT NOT NULL
);
"""


class DatabaseManager:
    """Thread-safe database connection manager for PostgreSQL and SQLite."""

    def __init__(self, database_url: str | None = None) -> None:
        raw_url = database_url or get_settings().database_url
        if raw_url.startswith("postgres://"):
            raw_url = raw_url.replace("postgres://", "postgresql://", 1)
        self.database_url = raw_url
        self.is_postgres = self.database_url.startswith("postgresql")
        self._lock = threading.RLock()
        self._memory_conn: sqlite3.Connection | None = None
        if not self.is_postgres:
            self._sqlite_path = self._parse_sqlite_path(self.database_url)
        else:
            self._sqlite_path = ""

    @staticmethod
    def _parse_sqlite_path(url: str) -> str:
        if url == "sqlite:///:memory:":
            return ":memory:"
        raw = url.replace("sqlite:///", "", 1)
        Path(raw).parent.mkdir(parents=True, exist_ok=True)
        return raw

    def init_schema(self) -> None:
        """Create tables if not already present and apply lightweight column migrations."""
        if self.is_postgres:
            sql_file = Path(__file__).resolve().parents[2] / "migrations" / "sql" / "001_init.sql"
            ddl = sql_file.read_text(encoding="utf-8")
            with self.connection() as conn:
                with conn.cursor() as cur:
                    cur.execute(ddl)
                    cur.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT FALSE;")
                    cur.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT TRUE;")
                    cur.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_image TEXT;")
                    cur.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS eod_alerts_enabled BOOLEAN NOT NULL DEFAULT FALSE;")
                    cur.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS alert_email VARCHAR(255) NOT NULL DEFAULT '';")
                    cur.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS alert_send_time_ist VARCHAR(10) NOT NULL DEFAULT '15:45';")
                    cur.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS last_eod_alert_date VARCHAR(16) NOT NULL DEFAULT '';")
                    cur.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS ipo_alerts_enabled BOOLEAN NOT NULL DEFAULT FALSE;")
                    cur.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS ipo_alert_email VARCHAR(255) NOT NULL DEFAULT '';")
                    cur.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS last_ipo_alert_digest VARCHAR(128) NOT NULL DEFAULT '';")
                    cur.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS last_ipo_alert_at VARCHAR(64) NOT NULL DEFAULT '';")
                    cur.execute("ALTER TABLE ipo ADD COLUMN IF NOT EXISTS prev_gmp DOUBLE PRECISION NOT NULL DEFAULT 0.0;")
                    cur.execute("ALTER TABLE ipo ADD COLUMN IF NOT EXISTS gmp_updated_at VARCHAR(64) NOT NULL DEFAULT '';")
                conn.commit()
        else:
            with self.connection() as conn:
                conn.executescript(SQLITE_SCHEMA_SQL)
                cols = {row["name"] for row in conn.execute("PRAGMA table_info(users)").fetchall()}
                if "is_admin" not in cols:
                    conn.execute("ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0")
                if "email_verified" not in cols:
                    conn.execute("ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 1")
                if "profile_image" not in cols:
                    conn.execute("ALTER TABLE users ADD COLUMN profile_image TEXT")
                if "eod_alerts_enabled" not in cols:
                    conn.execute("ALTER TABLE users ADD COLUMN eod_alerts_enabled INTEGER NOT NULL DEFAULT 0")
                if "alert_email" not in cols:
                    conn.execute("ALTER TABLE users ADD COLUMN alert_email TEXT NOT NULL DEFAULT ''")
                if "alert_send_time_ist" not in cols:
                    conn.execute("ALTER TABLE users ADD COLUMN alert_send_time_ist TEXT NOT NULL DEFAULT '15:45'")
                if "last_eod_alert_date" not in cols:
                    conn.execute("ALTER TABLE users ADD COLUMN last_eod_alert_date TEXT NOT NULL DEFAULT ''")
                if "ipo_alerts_enabled" not in cols:
                    conn.execute("ALTER TABLE users ADD COLUMN ipo_alerts_enabled INTEGER NOT NULL DEFAULT 0")
                if "ipo_alert_email" not in cols:
                    conn.execute("ALTER TABLE users ADD COLUMN ipo_alert_email TEXT NOT NULL DEFAULT ''")
                if "last_ipo_alert_digest" not in cols:
                    conn.execute("ALTER TABLE users ADD COLUMN last_ipo_alert_digest TEXT NOT NULL DEFAULT ''")
                if "last_ipo_alert_at" not in cols:
                    conn.execute("ALTER TABLE users ADD COLUMN last_ipo_alert_at TEXT NOT NULL DEFAULT ''")

                ipo_cols = {row["name"] for row in conn.execute("PRAGMA table_info(ipo)").fetchall()}
                if "prev_gmp" not in ipo_cols:
                    conn.execute("ALTER TABLE ipo ADD COLUMN prev_gmp REAL NOT NULL DEFAULT 0.0")
                if "gmp_updated_at" not in ipo_cols:
                    conn.execute("ALTER TABLE ipo ADD COLUMN gmp_updated_at TEXT NOT NULL DEFAULT ''")
                conn.commit()

    @contextmanager
    def connection(self) -> Iterator[Any]:
        """Yield a database connection (psycopg for Postgres, sqlite3 for SQLite)."""
        if self.is_postgres:
            import psycopg  # type: ignore[import-not-found]
            from psycopg.rows import dict_row  # type: ignore[import-not-found]

            pg_url = self.database_url.replace("postgresql+psycopg://", "postgresql://")
            conn = psycopg.connect(pg_url, row_factory=dict_row)
            try:
                yield conn
            finally:
                conn.close()
        else:
            with self._lock:
                if self._sqlite_path == ":memory:":
                    if self._memory_conn is None:
                        self._memory_conn = sqlite3.connect(":memory:", check_same_thread=False)
                        self._memory_conn.row_factory = sqlite3.Row
                    yield self._memory_conn
                else:
                    conn = sqlite3.connect(self._sqlite_path, check_same_thread=False)
                    conn.row_factory = sqlite3.Row
                    try:
                        yield conn
                    finally:
                        conn.close()

    def execute_query(self, sql: str, params: tuple[Any, ...] = ()) -> list[dict[str, Any]]:
        """Execute a parameterized SELECT query and return rows as dicts."""
        formatted_sql = sql.replace("?", "%s") if self.is_postgres else sql
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(formatted_sql, params)
            rows = cur.fetchall()
            return [dict(row) for row in rows]

    def execute_one(self, sql: str, params: tuple[Any, ...] = ()) -> dict[str, Any] | None:
        """Execute a parameterized SELECT query and return the first row or None."""
        rows = self.execute_query(sql, params)
        return rows[0] if rows else None

    def execute_write(self, sql: str, params: tuple[Any, ...] = ()) -> int:
        """Execute a parameterized INSERT/UPDATE/DELETE query and return last row id or rowcount."""
        formatted_sql = sql.replace("?", "%s") if self.is_postgres else sql
        with self.connection() as conn:
            cur = conn.cursor()
            upper_sql = formatted_sql.lstrip().upper()
            if (
                self.is_postgres
                and upper_sql.startswith("INSERT")
                and "RETURNING" not in upper_sql
                and "INTO SYSTEM_SETTINGS" not in upper_sql
            ):
                formatted_sql = formatted_sql.rstrip().rstrip(";") + " RETURNING id"
                cur.execute(formatted_sql, params)
                row = cur.fetchone()
                conn.commit()
                return int(row["id"]) if row and "id" in row else cur.rowcount
            cur.execute(formatted_sql, params)
            conn.commit()
            return int(cur.lastrowid) if cur.lastrowid else cur.rowcount


_db_manager: DatabaseManager | None = None


def get_db() -> DatabaseManager:
    """Return singleton DatabaseManager."""
    global _db_manager
    if _db_manager is None:
        _db_manager = DatabaseManager()
    return _db_manager


def set_db(db: DatabaseManager) -> None:
    """Override DatabaseManager (used in test fixtures)."""
    global _db_manager
    _db_manager = db
