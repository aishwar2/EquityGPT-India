"""Pydantic v2 schemas for authentication, stocks, analysis, portfolio, IPOs, watchlist, news, and AI chat."""

from __future__ import annotations

from datetime import date
from typing import Any, Literal

from pydantic import BaseModel, Field


# ----------------------------------------------------------------------
# Auth & User
# ----------------------------------------------------------------------
class RegisterRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=255)
    full_name: str = Field(..., min_length=2, max_length=120)
    password: str = Field(..., min_length=8, max_length=128)


class RegisterOtpVerifyRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=255)
    otp: str = Field(..., min_length=6, max_length=6)


class RegisterSendOtpResponse(BaseModel):
    status: str
    message: str
    email: str
    delivery: str
    expires_in_minutes: int = 10
    dev_otp: str | None = None


class RegisterVerifyResponse(BaseModel):
    status: str
    message: str
    email: str
    pending_approval: bool = True


class LoginRequest(BaseModel):
    username: str | None = Field(default=None, min_length=1, max_length=255)
    email: str | None = Field(default=None, min_length=1, max_length=255)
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
    preferred_model: Literal["gemini", "llama3.2", "qwen2.5"] | None = None
    risk_profile: Literal["conservative", "moderate", "aggressive"] | None = None


class ProfileImageUpdate(BaseModel):
    profile_image: str | None = Field(default=None, max_length=1_400_000)


class UserResponse(BaseModel):
    id: int
    email: str
    full_name: str
    auth_provider: str
    preferred_model: str
    risk_profile: str
    profile_image: str | None = None
    is_admin: bool = False


class AdminUserResponse(UserResponse):
    profile_image: str | None = Field(default=None, exclude=True)
    is_active: bool
    email_verified: bool = True
    created_at: str


class AdminUserListResponse(BaseModel):
    total: int
    active_count: int
    admin_count: int
    items: list[AdminUserResponse]


class AdminUserCreateRequest(BaseModel):
    username: str = Field(..., min_length=2, max_length=255)
    full_name: str = Field(..., min_length=2, max_length=120)
    password: str = Field(..., min_length=8, max_length=128)
    preferred_model: Literal["gemini", "llama3.2", "qwen2.5"] = "gemini"
    risk_profile: Literal["conservative", "moderate", "aggressive"] = "moderate"
    is_active: bool = True
    is_admin: bool = False


class AdminUserUpdateRequest(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    password: str | None = Field(default=None, min_length=8, max_length=128)
    preferred_model: Literal["gemini", "llama3.2", "qwen2.5"] | None = None
    risk_profile: Literal["conservative", "moderate", "aggressive"] | None = None
    is_active: bool | None = None
    is_admin: bool | None = None


class SmtpConfigResponse(BaseModel):
    configured: bool
    smtp_host: str
    smtp_port: int
    smtp_user: str
    has_password: bool
    smtp_from: str
    smtp_use_tls: bool
    source: str


class SmtpConfigUpdateRequest(BaseModel):
    smtp_host: str = Field(..., min_length=1, max_length=255)
    smtp_port: int = Field(default=587, ge=1, le=65535)
    smtp_user: str = Field(default="", max_length=255)
    smtp_password: str | None = Field(default=None, max_length=255)
    smtp_from: str = Field(default="", max_length=255)
    smtp_use_tls: bool = True


class SmtpTestRequest(BaseModel):
    recipient_email: str = Field(..., min_length=5, max_length=255)


class AdminStockCreateRequest(BaseModel):
    ticker: str = Field(..., min_length=1, max_length=24)
    name: str = Field(..., min_length=2, max_length=180)
    exchange: Literal["NSE", "BSE"] = "NSE"
    sector: str = Field(..., min_length=2, max_length=80)
    industry: str = Field(default="", max_length=120)
    market_cap_category: Literal["Large Cap", "Mid Cap", "Small Cap"] = "Large Cap"
    cmp: float = Field(default=0, ge=0)
    prev_close: float = Field(default=0, ge=0)
    day_change_pct: float = 0
    high_52w: float = Field(default=0, ge=0)
    low_52w: float = Field(default=0, ge=0)
    market_cap_cr: float = Field(default=0, ge=0)
    pe_ratio: float = Field(default=0, ge=0)
    sector_pe: float = Field(default=24, ge=0)
    eps: float = Field(default=0)
    roe: float = Field(default=0)
    roce: float = Field(default=0)
    debt_to_equity: float = Field(default=0, ge=0)
    promoter_holding: float = Field(default=0, ge=0)
    fii_holding: float = Field(default=0, ge=0)
    dii_holding: float = Field(default=0, ge=0)
    revenue_growth_yoy: float = Field(default=0)
    profit_growth_yoy: float = Field(default=0)
    dividend_yield: float = Field(default=0, ge=0)
    rsi_14: float = Field(default=55, ge=0, le=100)
    dma_50: float = Field(default=0, ge=0)
    dma_200: float = Field(default=0, ge=0)
    beta: float = Field(default=1, ge=0)
    volume_ratio: float = Field(default=1, ge=0)
    themes: str = Field(default="", max_length=255)
    description: str = Field(default="", max_length=5000)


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


class PortfolioSnapshotHolding(BaseModel):
    ticker: str = Field(..., min_length=1, max_length=24)
    cmp: float = Field(..., gt=0)
    current_value: float = Field(..., ge=0)
    quantity: float = Field(..., ge=0)


class PortfolioHistorySnapshotInput(BaseModel):
    snapshot_date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    current_value: float = Field(..., ge=0)
    invested_amount: float = Field(..., ge=0)
    holdings: list[PortfolioSnapshotHolding] = Field(default_factory=list, max_length=500)


class PortfolioHistorySyncRequest(BaseModel):
    items: list[PortfolioHistorySnapshotInput] = Field(default_factory=list, max_length=500)


class MutualFundInvestmentRecord(BaseModel):
    date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    amount: float = Field(..., gt=0)
    units: float = Field(..., gt=0)
    nav: float = Field(..., gt=0)


class MutualFundPurchaseNavRequest(BaseModel):
    scheme_code: int = Field(..., gt=0)
    invested_on: date
    amount: float = Field(..., gt=0)


class MutualFundNavRefreshRequest(BaseModel):
    scheme_codes: list[int] = Field(default_factory=list, max_length=100)


class TrackedMutualFundRecord(BaseModel):
    scheme_code: int = Field(..., gt=0)
    scheme_name: str = Field(..., min_length=1, max_length=300)
    category: str = Field(default="Other", max_length=100)
    units: float = Field(..., ge=0)
    invested_amount: float = Field(..., ge=0)
    average_nav: float = Field(..., ge=0)
    latest_nav: float = Field(..., ge=0)
    latest_nav_date: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    investments: list[MutualFundInvestmentRecord] = Field(default_factory=list, max_length=500)
    unattributed_invested_amount: float = Field(default=0, ge=0)
    sip_monthly_amount: float | None = Field(default=None, gt=0)
    sip_day: int | None = Field(default=None, ge=1, le=31)


class TrackedMutualFundsSyncRequest(BaseModel):
    funds: list[TrackedMutualFundRecord] = Field(default_factory=list, max_length=100)


class PortfolioHoldingView(BaseModel):
    ticker: str
    name: str
    sector: str
    quantity: float
    buy_price: float
    cmp: float
    market_cap_category: str = "Unclassified"
    beta: float = 1.0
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
    ticker: str = Field(..., min_length=1, max_length=30)
    exchange: Literal["AUTO", "NSE", "BSE", "MCX"] = "AUTO"
    target_price: float | None = Field(default=None, gt=0)
    notes: str = Field(default="", max_length=255)


class WatchlistAlertSettingsUpdate(BaseModel):
    eod_alerts_enabled: bool = True
    alert_email: str = Field(default="", max_length=255)
    alert_send_time_ist: str = Field(default="15:45", pattern=r"^\d{2}:\d{2}$")


class WatchlistAlertSettingsResponse(BaseModel):
    eod_alerts_enabled: bool
    alert_email: str
    alert_send_time_ist: str
    last_eod_alert_date: str


class WatchlistSendAlertRequest(BaseModel):
    recipient_email: str | None = Field(default=None, max_length=255)


class WatchlistSendAlertResponse(BaseModel):
    status: str
    recipient_email: str
    delivery: str
    report_date_ist: str
    items_count: int
    preview_text: str


# ----------------------------------------------------------------------
# IPO & GMP Alerts
# ----------------------------------------------------------------------
class IPOAlertSettingsUpdate(BaseModel):
    ipo_alerts_enabled: bool = True
    ipo_alert_email: str = Field(default="", max_length=255)


class IPOAlertSettingsResponse(BaseModel):
    ipo_alerts_enabled: bool
    ipo_alert_email: str
    last_ipo_alert_at: str
    upcoming_count: int = 0
    gmp_changes_count: int = 0


class IPOAlertSendRequest(BaseModel):
    recipient_email: str | None = Field(default=None, max_length=255)


class IPOAlertSendResponse(BaseModel):
    status: str
    recipient_email: str
    delivery: str
    report_date_ist: str
    upcoming_count: int
    gmp_changes_count: int
    preview_text: str


# ----------------------------------------------------------------------
# AI Advisor Chat
# ----------------------------------------------------------------------
class ChatRequest(BaseModel):
    message: str = Field(..., min_length=2, max_length=1000)
    model: Literal["gemini", "llama3.2", "qwen2.5"] | None = None
    history: list[dict[str, str]] = Field(default_factory=list, max_length=12)
    portfolio_context: bool = True
    deep_quant: bool = False


class ChatQuantMetric(BaseModel):
    label: str
    value: str
    detail: str = ""
    tone: Literal["positive", "negative", "neutral"] = "neutral"


class ChatQuantAnalysis(BaseModel):
    title: str
    summary: str
    metrics: list[ChatQuantMetric] = Field(default_factory=list, max_length=3)
    insights: list[str] = Field(default_factory=list, max_length=3)
    follow_ups: list[str] = Field(default_factory=list, max_length=3)
    quant_checks: list[str] = Field(default_factory=list, max_length=5)


class ChatResponse(BaseModel):
    reply: str
    model: str
    engine: str
    disclaimer: str
    referenced_tickers: list[str]
    quant_analysis: ChatQuantAnalysis
