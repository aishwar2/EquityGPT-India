"""Initial MarketMitra AI schema covering all 9 core tables.

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-06
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0001_initial_schema"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("full_name", sa.String(length=120), nullable=False),
        sa.Column("hashed_password", sa.String(length=255), nullable=False, server_default=""),
        sa.Column("auth_provider", sa.String(length=32), nullable=False, server_default="local"),
        sa.Column("google_sub", sa.String(length=128), nullable=True),
        sa.Column("preferred_model", sa.String(length=64), nullable=False, server_default="llama3.2"),
        sa.Column("risk_profile", sa.String(length=32), nullable=False, server_default="moderate"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("email"),
        sa.UniqueConstraint("google_sub"),
    )
    op.create_index("ix_users_email", "users", ["email"])

    op.create_table(
        "stocks",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("ticker", sa.String(length=24), nullable=False),
        sa.Column("name", sa.String(length=180), nullable=False),
        sa.Column("exchange", sa.String(length=16), nullable=False),
        sa.Column("sector", sa.String(length=80), nullable=False),
        sa.Column("industry", sa.String(length=120), nullable=False),
        sa.Column("market_cap_category", sa.String(length=24), nullable=False),
        sa.Column("cmp", sa.Float(), nullable=False),
        sa.Column("prev_close", sa.Float(), nullable=False),
        sa.Column("day_change_pct", sa.Float(), nullable=False),
        sa.Column("high_52w", sa.Float(), nullable=False),
        sa.Column("low_52w", sa.Float(), nullable=False),
        sa.Column("market_cap_cr", sa.Float(), nullable=False),
        sa.Column("pe_ratio", sa.Float(), nullable=False),
        sa.Column("sector_pe", sa.Float(), nullable=False),
        sa.Column("eps", sa.Float(), nullable=False),
        sa.Column("roe", sa.Float(), nullable=False),
        sa.Column("roce", sa.Float(), nullable=False),
        sa.Column("debt_to_equity", sa.Float(), nullable=False),
        sa.Column("promoter_holding", sa.Float(), nullable=False),
        sa.Column("fii_holding", sa.Float(), nullable=False),
        sa.Column("dii_holding", sa.Float(), nullable=False),
        sa.Column("revenue_growth_yoy", sa.Float(), nullable=False),
        sa.Column("profit_growth_yoy", sa.Float(), nullable=False),
        sa.Column("dividend_yield", sa.Float(), nullable=False),
        sa.Column("rsi_14", sa.Float(), nullable=False),
        sa.Column("dma_50", sa.Float(), nullable=False),
        sa.Column("dma_200", sa.Float(), nullable=False),
        sa.Column("beta", sa.Float(), nullable=False),
        sa.Column("volume_ratio", sa.Float(), nullable=False),
        sa.Column("themes", sa.String(length=255), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("ticker"),
    )
    op.create_index("ix_stocks_ticker", "stocks", ["ticker"])
    op.create_index("ix_stocks_sector", "stocks", ["sector"])

    op.create_table(
        "financials",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("stock_id", sa.Integer(), nullable=False),
        sa.Column("fiscal_year", sa.String(length=16), nullable=False),
        sa.Column("revenue_cr", sa.Float(), nullable=False),
        sa.Column("ebitda_cr", sa.Float(), nullable=False),
        sa.Column("net_profit_cr", sa.Float(), nullable=False),
        sa.Column("operating_margin_pct", sa.Float(), nullable=False),
        sa.Column("eps", sa.Float(), nullable=False),
        sa.Column("free_cash_flow_cr", sa.Float(), nullable=False),
        sa.ForeignKeyConstraint(["stock_id"], ["stocks.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_financials_stock_id", "financials", ["stock_id"])

    op.create_table(
        "portfolios",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("description", sa.String(length=255), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_portfolios_user_id", "portfolios", ["user_id"])

    op.create_table(
        "holdings",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("portfolio_id", sa.Integer(), nullable=False),
        sa.Column("ticker", sa.String(length=24), nullable=False),
        sa.Column("quantity", sa.Float(), nullable=False),
        sa.Column("buy_price", sa.Float(), nullable=False),
        sa.Column("added_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["portfolio_id"], ["portfolios.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_holdings_portfolio_id", "holdings", ["portfolio_id"])
    op.create_index("ix_holdings_ticker", "holdings", ["ticker"])

    op.create_table(
        "ipo",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("company", sa.String(length=180), nullable=False),
        sa.Column("symbol", sa.String(length=24), nullable=False),
        sa.Column("sector", sa.String(length=80), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False),
        sa.Column("issue_price_min", sa.Float(), nullable=False),
        sa.Column("issue_price_max", sa.Float(), nullable=False),
        sa.Column("lot_size", sa.Integer(), nullable=False),
        sa.Column("issue_size_cr", sa.Float(), nullable=False),
        sa.Column("gmp", sa.Float(), nullable=False),
        sa.Column("qib_subscription", sa.Float(), nullable=False),
        sa.Column("nii_subscription", sa.Float(), nullable=False),
        sa.Column("retail_subscription", sa.Float(), nullable=False),
        sa.Column("total_subscription", sa.Float(), nullable=False),
        sa.Column("open_date", sa.String(length=32), nullable=False),
        sa.Column("close_date", sa.String(length=32), nullable=False),
        sa.Column("listing_date", sa.String(length=32), nullable=False),
        sa.Column("fundamentals_note", sa.Text(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("company"),
    )
    op.create_index("ix_ipo_status", "ipo", ["status"])

    op.create_table(
        "watchlists",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("ticker", sa.String(length=24), nullable=False),
        sa.Column("target_price", sa.Float(), nullable=True),
        sa.Column("notes", sa.String(length=255), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "ticker", name="uq_watchlist_user_ticker"),
    )
    op.create_index("ix_watchlists_user_id", "watchlists", ["user_id"])

    op.create_table(
        "recommendations",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("stock_id", sa.Integer(), nullable=False),
        sa.Column("ticker", sa.String(length=24), nullable=False),
        sa.Column("fundamental_score", sa.Float(), nullable=False),
        sa.Column("technical_score", sa.Float(), nullable=False),
        sa.Column("growth_score", sa.Float(), nullable=False),
        sa.Column("risk_score", sa.Float(), nullable=False),
        sa.Column("final_score", sa.Float(), nullable=False),
        sa.Column("rating", sa.String(length=24), nullable=False),
        sa.Column("signal", sa.String(length=12), nullable=False),
        sa.Column("reasons_json", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["stock_id"], ["stocks.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_recommendations_ticker", "recommendations", ["ticker"])

    op.create_table(
        "market_news",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("title", sa.String(length=300), nullable=False),
        sa.Column("source", sa.String(length=64), nullable=False),
        sa.Column("url", sa.String(length=500), nullable=False),
        sa.Column("raw_summary", sa.Text(), nullable=False),
        sa.Column("ai_summary", sa.Text(), nullable=False),
        sa.Column("sentiment", sa.String(length=16), nullable=False),
        sa.Column("sentiment_score", sa.Float(), nullable=False),
        sa.Column("related_tickers", sa.String(length=255), nullable=False),
        sa.Column("published_at", sa.String(length=64), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_market_news_source", "market_news", ["source"])
    op.create_index("ix_market_news_sentiment", "market_news", ["sentiment"])


def downgrade() -> None:
    op.drop_table("market_news")
    op.drop_table("recommendations")
    op.drop_table("watchlists")
    op.drop_table("ipo")
    op.drop_table("holdings")
    op.drop_table("portfolios")
    op.drop_table("financials")
    op.drop_table("stocks")
    op.drop_table("users")
