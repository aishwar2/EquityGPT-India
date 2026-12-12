"""SQLAlchemy ORM models representing the 9 core MarketMitra AI tables."""

from __future__ import annotations

from datetime import UTC, datetime

try:
    from sqlalchemy import (
        Boolean,
        DateTime,
        Float,
        ForeignKey,
        Integer,
        String,
        Text,
        UniqueConstraint,
    )
    from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

    SQLALCHEMY_AVAILABLE = True
except ImportError:  # pragma: no cover - fallback when running in minimal local env
    SQLALCHEMY_AVAILABLE = False

if SQLALCHEMY_AVAILABLE:

    class Base(DeclarativeBase):
        """Declarative base for all MarketMitra AI SQLAlchemy models."""

    class User(Base):
        __tablename__ = "users"

        id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
        email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
        full_name: Mapped[str] = mapped_column(String(120), nullable=False)
        hashed_password: Mapped[str] = mapped_column(String(255), nullable=False, default="")
        auth_provider: Mapped[str] = mapped_column(String(32), nullable=False, default="local")
        google_sub: Mapped[str | None] = mapped_column(String(128), unique=True, nullable=True)
        preferred_model: Mapped[str] = mapped_column(String(64), nullable=False, default="llama3.2")
        risk_profile: Mapped[str] = mapped_column(String(32), nullable=False, default="moderate")
        profile_image: Mapped[str | None] = mapped_column(Text, nullable=True)
        is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
        is_admin: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
        email_verified: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
        eod_alerts_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
        alert_email: Mapped[str] = mapped_column(String(255), nullable=False, default="")
        alert_send_time_ist: Mapped[str] = mapped_column(String(10), nullable=False, default="15:45")
        last_eod_alert_date: Mapped[str] = mapped_column(String(16), nullable=False, default="")
        created_at: Mapped[datetime] = mapped_column(
            DateTime(timezone=True), default=lambda: datetime.now(UTC)
        )

        portfolios: Mapped[list[Portfolio]] = relationship(back_populates="user", cascade="all, delete-orphan")
        watchlists: Mapped[list[Watchlist]] = relationship(back_populates="user", cascade="all, delete-orphan")

    class Stock(Base):
        __tablename__ = "stocks"

        id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
        ticker: Mapped[str] = mapped_column(String(24), unique=True, index=True, nullable=False)
        name: Mapped[str] = mapped_column(String(180), nullable=False)
        exchange: Mapped[str] = mapped_column(String(16), nullable=False, default="NSE")
        sector: Mapped[str] = mapped_column(String(80), index=True, nullable=False)
        industry: Mapped[str] = mapped_column(String(120), nullable=False, default="")
        market_cap_category: Mapped[str] = mapped_column(String(24), nullable=False, default="Large Cap")
        cmp: Mapped[float] = mapped_column(Float, nullable=False)
        prev_close: Mapped[float] = mapped_column(Float, nullable=False)
        day_change_pct: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
        high_52w: Mapped[float] = mapped_column(Float, nullable=False)
        low_52w: Mapped[float] = mapped_column(Float, nullable=False)
        market_cap_cr: Mapped[float] = mapped_column(Float, nullable=False)
        pe_ratio: Mapped[float] = mapped_column(Float, nullable=False)
        sector_pe: Mapped[float] = mapped_column(Float, nullable=False, default=24.0)
        eps: Mapped[float] = mapped_column(Float, nullable=False)
        roe: Mapped[float] = mapped_column(Float, nullable=False)
        roce: Mapped[float] = mapped_column(Float, nullable=False)
        debt_to_equity: Mapped[float] = mapped_column(Float, nullable=False)
        promoter_holding: Mapped[float] = mapped_column(Float, nullable=False)
        fii_holding: Mapped[float] = mapped_column(Float, nullable=False)
        dii_holding: Mapped[float] = mapped_column(Float, nullable=False)
        revenue_growth_yoy: Mapped[float] = mapped_column(Float, nullable=False)
        profit_growth_yoy: Mapped[float] = mapped_column(Float, nullable=False)
        dividend_yield: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
        rsi_14: Mapped[float] = mapped_column(Float, nullable=False, default=55.0)
        dma_50: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
        dma_200: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
        beta: Mapped[float] = mapped_column(Float, nullable=False, default=1.0)
        volume_ratio: Mapped[float] = mapped_column(Float, nullable=False, default=1.0)
        themes: Mapped[str] = mapped_column(String(255), nullable=False, default="")
        description: Mapped[str] = mapped_column(Text, nullable=False, default="")
        updated_at: Mapped[datetime] = mapped_column(
            DateTime(timezone=True), default=lambda: datetime.now(UTC)
        )

        financials: Mapped[list[Financial]] = relationship(back_populates="stock", cascade="all, delete-orphan")
        recommendations: Mapped[list[Recommendation]] = relationship(
            back_populates="stock", cascade="all, delete-orphan"
        )

    class Financial(Base):
        __tablename__ = "financials"

        id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
        stock_id: Mapped[int] = mapped_column(ForeignKey("stocks.id", ondelete="CASCADE"), index=True)
        fiscal_year: Mapped[str] = mapped_column(String(16), nullable=False)
        revenue_cr: Mapped[float] = mapped_column(Float, nullable=False)
        ebitda_cr: Mapped[float] = mapped_column(Float, nullable=False)
        net_profit_cr: Mapped[float] = mapped_column(Float, nullable=False)
        operating_margin_pct: Mapped[float] = mapped_column(Float, nullable=False)
        eps: Mapped[float] = mapped_column(Float, nullable=False)
        free_cash_flow_cr: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)

        stock: Mapped[Stock] = relationship(back_populates="financials")

    class Portfolio(Base):
        __tablename__ = "portfolios"

        id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
        user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
        name: Mapped[str] = mapped_column(String(120), nullable=False, default="Primary Portfolio")
        description: Mapped[str] = mapped_column(String(255), nullable=False, default="")
        created_at: Mapped[datetime] = mapped_column(
            DateTime(timezone=True), default=lambda: datetime.now(UTC)
        )

        user: Mapped[User] = relationship(back_populates="portfolios")
        holdings: Mapped[list[Holding]] = relationship(back_populates="portfolio", cascade="all, delete-orphan")

    class Holding(Base):
        __tablename__ = "holdings"

        id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
        portfolio_id: Mapped[int] = mapped_column(ForeignKey("portfolios.id", ondelete="CASCADE"), index=True)
        ticker: Mapped[str] = mapped_column(String(24), index=True, nullable=False)
        quantity: Mapped[float] = mapped_column(Float, nullable=False)
        buy_price: Mapped[float] = mapped_column(Float, nullable=False)
        added_at: Mapped[datetime] = mapped_column(
            DateTime(timezone=True), default=lambda: datetime.now(UTC)
        )

        portfolio: Mapped[Portfolio] = relationship(back_populates="holdings")

    class PortfolioHistorySnapshot(Base):
        __tablename__ = "portfolio_history_snapshots"
        __table_args__ = (
            UniqueConstraint("user_id", "snapshot_date", name="uq_portfolio_history_user_date"),
        )

        id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
        user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
        snapshot_date: Mapped[str] = mapped_column(String(10), nullable=False)
        current_value: Mapped[float] = mapped_column(Float, nullable=False)
        invested_amount: Mapped[float] = mapped_column(Float, nullable=False)
        holdings_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")

    class TrackedMutualFund(Base):
        __tablename__ = "tracked_mutual_funds"
        __table_args__ = (
            UniqueConstraint("user_id", "scheme_code", name="uq_tracked_fund_user_scheme"),
        )

        id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
        user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
        scheme_code: Mapped[int] = mapped_column(Integer, nullable=False)
        fund_json: Mapped[str] = mapped_column(Text, nullable=False)

    class IPO(Base):
        __tablename__ = "ipo"

        id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
        company: Mapped[str] = mapped_column(String(180), unique=True, nullable=False)
        symbol: Mapped[str] = mapped_column(String(24), nullable=False)
        sector: Mapped[str] = mapped_column(String(80), nullable=False)
        status: Mapped[str] = mapped_column(String(24), index=True, nullable=False)  # upcoming | open | closed
        issue_price_min: Mapped[float] = mapped_column(Float, nullable=False)
        issue_price_max: Mapped[float] = mapped_column(Float, nullable=False)
        lot_size: Mapped[int] = mapped_column(Integer, nullable=False)
        issue_size_cr: Mapped[float] = mapped_column(Float, nullable=False)
        gmp: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
        qib_subscription: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
        nii_subscription: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
        retail_subscription: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
        total_subscription: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
        open_date: Mapped[str] = mapped_column(String(32), nullable=False)
        close_date: Mapped[str] = mapped_column(String(32), nullable=False)
        listing_date: Mapped[str] = mapped_column(String(32), nullable=False)
        fundamentals_note: Mapped[str] = mapped_column(Text, nullable=False, default="")

    class Watchlist(Base):
        __tablename__ = "watchlists"
        __table_args__ = (UniqueConstraint("user_id", "ticker", name="uq_watchlist_user_ticker"),)

        id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
        user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
        ticker: Mapped[str] = mapped_column(String(24), index=True, nullable=False)
        target_price: Mapped[float | None] = mapped_column(Float, nullable=True)
        notes: Mapped[str] = mapped_column(String(255), nullable=False, default="")
        created_at: Mapped[datetime] = mapped_column(
            DateTime(timezone=True), default=lambda: datetime.now(UTC)
        )

        user: Mapped[User] = relationship(back_populates="watchlists")

    class Recommendation(Base):
        __tablename__ = "recommendations"

        id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
        stock_id: Mapped[int] = mapped_column(ForeignKey("stocks.id", ondelete="CASCADE"), index=True)
        ticker: Mapped[str] = mapped_column(String(24), index=True, nullable=False)
        fundamental_score: Mapped[float] = mapped_column(Float, nullable=False)
        technical_score: Mapped[float] = mapped_column(Float, nullable=False)
        growth_score: Mapped[float] = mapped_column(Float, nullable=False)
        risk_score: Mapped[float] = mapped_column(Float, nullable=False)
        final_score: Mapped[float] = mapped_column(Float, nullable=False)
        rating: Mapped[str] = mapped_column(String(24), nullable=False)  # Strong Buy | Buy | Hold | Reduce | Sell
        signal: Mapped[str] = mapped_column(String(12), nullable=False)  # BUY | HOLD | SELL
        reasons_json: Mapped[str] = mapped_column(Text, nullable=False)
        created_at: Mapped[datetime] = mapped_column(
            DateTime(timezone=True), default=lambda: datetime.now(UTC)
        )

        stock: Mapped[Stock] = relationship(back_populates="recommendations")

    class MarketNews(Base):
        __tablename__ = "market_news"

        id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
        title: Mapped[str] = mapped_column(String(300), nullable=False)
        source: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
        url: Mapped[str] = mapped_column(String(500), nullable=False)
        raw_summary: Mapped[str] = mapped_column(Text, nullable=False)
        ai_summary: Mapped[str] = mapped_column(Text, nullable=False)
        sentiment: Mapped[str] = mapped_column(String(16), index=True, nullable=False)  # Bullish | Bearish | Neutral
        sentiment_score: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
        related_tickers: Mapped[str] = mapped_column(String(255), nullable=False, default="")
        published_at: Mapped[str] = mapped_column(String(64), nullable=False)
