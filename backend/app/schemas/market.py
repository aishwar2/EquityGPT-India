"""Pydantic v2 schemas for authentication, stocks, analysis, portfolio, IPOs, watchlist, news, and AI chat."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field


# ----------------------------------------------------------------------
# Auth & User
# ----------------------------------------------------------------------
class RegisterRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=255)
    full_name: str = Field(..., min_length=2, max_length=120)
    password: str = Field(..., min_length=8, max_length=128)


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=255)
    password: str = Field(..., min_length=1, max_length=128)


class GoogleAuthRequest(BaseModel):
    id_token: str | None = None
    code: str | None = None
    email: str | None = None
    full_name: str | None = None


class RefreshTokenRequest(BaseModel):
    refresh_token: str = Field(..., min_length=10)


class UserPreferencesUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    preferred_model: Literal["llama3.2", "qwen2.5"] | None = None
    risk_profile: Literal["conservative", "moderate", "aggressive"] | None = None


class UserResponse(BaseModel):
    id: int
    email: str
    full_name: str
    auth_provider: str
    preferred_model: str
    risk_profile: str


class AuthResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    user: UserResponse


# ----------------------------------------------------------------------
# Stocks & Analysis
# ----------------------------------------------------------------------
class FinancialRow(BaseModel):
    fiscal_year: str
    revenue_cr: float
    ebitda_cr: float
    net_profit_cr: float
    operating_margin_pct: float
    eps: float
    free_cash_flow_cr: float


class RecommendationScore(BaseModel):
    ticker: str
    fundamental_score: float
    technical_score: float
    growth_score: float
    risk_score: float
    final_score: float
    rating: str
    signal: str
    risk_level: str
    reasons: list[str]


class StockSummary(BaseModel):
    id: int
    ticker: str
    name: str
    exchange: str
    sector: str
    industry: str
    market_cap_category: str
    cmp: float
    prev_close: float
    day_change_pct: float
    high_52w: float
    low_52w: float
    market_cap_cr: float
    pe_ratio: float
    sector_pe: float
    eps: float
    roe: float
    roce: float
    debt_to_equity: float
    promoter_holding: float
    fii_holding: float
    dii_holding: float
    revenue_growth_yoy: float
    profit_growth_yoy: float
    dividend_yield: float
    rsi_14: float
    dma_50: float
    dma_200: float
    beta: float
    volume_ratio: float
    themes: str
    description: str


class StockAnalysisResponse(BaseModel):
    stock: StockSummary
    financials: list[FinancialRow]
    recommendation: RecommendationScore
    price_history: list[dict[str, Any]]
    related_news: list[dict[str, Any]]


# ----------------------------------------------------------------------
# Portfolio
# ----------------------------------------------------------------------
class PortfolioCSVRequest(BaseModel):
    csv_content: str = Field(..., min_length=5, max_length=200000)


class HoldingInput(BaseModel):
    ticker: str = Field(..., min_length=1, max_length=24)
    quantity: float = Field(..., gt=0)
    buy_price: float = Field(..., gt=0)


class PortfolioHoldingView(BaseModel):
    ticker: str
    name: str
    sector: str
    quantity: float
    buy_price: float
    cmp: float
    invested_value: float
    current_value: float
    pnl: float
    pnl_pct: float
    weight_pct: float
    risk_score: float
    ai_rating: str
    ai_score: float


class SectorAllocationItem(BaseModel):
    sector: str
    weight_pct: float
    value: float


class PortfolioAnalysisResponse(BaseModel):
    portfolio_name: str = "Core India Equity"
    total_invested: float
    current_value: float
    total_pnl: float
    total_pnl_pct: float
    day_pnl: float
    day_pnl_pct: float
    risk_score: float
    risk_level: str
    diversification_score: float
    holdings: list[PortfolioHoldingView]
    sector_allocation: list[SectorAllocationItem]
    overexposure_alerts: list[str]
    suggestions: list[str]


# ----------------------------------------------------------------------
# Watchlist
# ----------------------------------------------------------------------
class WatchlistAddRequest(BaseModel):
    ticker: str = Field(..., min_length=1, max_length=24)
    target_price: float | None = Field(default=None, gt=0)
    notes: str = Field(default="", max_length=255)


# ----------------------------------------------------------------------
# AI Advisor Chat
# ----------------------------------------------------------------------
class ChatRequest(BaseModel):
    message: str = Field(..., min_length=2, max_length=1000)
    model: Literal["llama3.2", "qwen2.5"] | None = None


class ChatResponse(BaseModel):
    reply: str
    model: str
    engine: str
    disclaimer: str
    referenced_tickers: list[str]
