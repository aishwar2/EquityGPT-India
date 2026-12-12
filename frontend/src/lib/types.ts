export type AIModelOption = "gemini" | "llama3.2" | "qwen2.5";

export interface UserProfile {
  id: number;
  email: string;
  full_name: string;
  auth_provider: string;
  preferred_model: AIModelOption;
  risk_profile: "conservative" | "moderate" | "aggressive";
  profile_image?: string | null;
  is_admin?: boolean;
}

export interface AdminUserItem extends UserProfile {
  is_active: boolean;
  is_admin: boolean;
  email_verified?: boolean;
  created_at: string;
}

export interface RegisterSendOtpResponse {
  status: string;
  message: string;
  email: string;
  delivery: string;
  expires_in_minutes: number;
  dev_otp?: string | null;
}

export interface RegisterVerifyResponse {
  status: string;
  message: string;
  email: string;
  pending_approval: boolean;
}

export interface AdminUserListResponse {
  total: number;
  active_count: number;
  admin_count: number;
  items: AdminUserItem[];
}

export interface AdminUserCreatePayload {
  username: string;
  full_name: string;
  password: string;
  preferred_model?: AIModelOption;
  risk_profile?: "conservative" | "moderate" | "aggressive";
  is_active?: boolean;
  is_admin?: boolean;
}

export interface AdminUserUpdatePayload {
  full_name?: string;
  password?: string;
  preferred_model?: AIModelOption;
  risk_profile?: "conservative" | "moderate" | "aggressive";
  is_active?: boolean;
  is_admin?: boolean;
}

export interface SmtpConfigResponse {
  configured: boolean;
  smtp_host: string;
  smtp_port: number;
  smtp_user: string;
  has_password: boolean;
  smtp_from: string;
  smtp_use_tls: boolean;
  source: string;
}

export interface SmtpConfigUpdatePayload {
  smtp_host: string;
  smtp_port: number;
  smtp_user: string;
  smtp_password?: string;
  smtp_from: string;
  smtp_use_tls: boolean;
}

export interface AdminStockCreatePayload {
  ticker: string;
  name: string;
  exchange: "NSE" | "BSE";
  sector: string;
  industry?: string;
  cmp?: number;
  prev_close?: number;
  market_cap_category?: "Large Cap" | "Mid Cap" | "Small Cap";
  description?: string;
}

export interface AuthResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  user: UserProfile;
}

export interface StockItem {
  id: number;
  ticker: string;
  name: string;
  exchange: string;
  sector: string;
  industry: string;
  market_cap_category: string;
  cmp: number;
  prev_close: number;
  day_change_pct: number;
  high_52w: number;
  low_52w: number;
  market_cap_cr: number;
  pe_ratio: number;
  sector_pe: number;
  eps: number;
  roe: number;
  roce: number;
  debt_to_equity: number;
  promoter_holding: number;
  fii_holding: number;
  dii_holding: number;
  revenue_growth_yoy: number;
  profit_growth_yoy: number;
  dividend_yield: number;
  rsi_14: number;
  dma_50: number;
  dma_200: number;
  beta: number;
  volume_ratio: number;
  themes: string;
  description: string;
  ai_score?: number;
  ai_rating?: string;
  ai_signal?: string;
  lower_circuit?: number;
  upper_circuit?: number;
  circuit_band_pct?: number;
}

export interface ScannerAdvisoryPick {
  ticker: string;
  name: string;
  exchange: string;
  sector: string;
  cmp: number;
  prev_close: number;
  day_change_pct: number;
  lower_circuit: number;
  upper_circuit: number;
  circuit_band_pct: number;
  ai_score: number;
  ai_rating: string;
  risk_level?: string;
  urgency?: string;
  reason: string;
}

export interface ScannerAdvisory {
  buy_picks: ScannerAdvisoryPick[];
  sell_fast_picks: ScannerAdvisoryPick[];
  note: string;
}

export interface FinancialRow {
  fiscal_year: string;
  revenue_cr: number;
  ebitda_cr: number;
  net_profit_cr: number;
  operating_margin_pct: number;
  eps: number;
  free_cash_flow_cr: number;
}

export interface RecommendationScore {
  ticker: string;
  fundamental_score: number;
  technical_score: number;
  growth_score: number;
  risk_score: number;
  final_score: number;
  rating: "Strong Buy" | "Buy" | "Hold" | "Reduce" | "Sell";
  signal: "BUY" | "HOLD" | "SELL";
  risk_level: string;
  reasons: string[];
}

export interface StockPricePoint {
  date?: string;
  month: string;
  price: number;
  open?: number;
  high?: number;
  low?: number;
  close?: number;
  volume?: number;
  dma_50: number;
  dma_200: number;
  mid_band: number;
}

export interface IntradayChartData {
  ticker: string;
  exchange: string;
  timeframe: "1m" | "1D";
  interval: string;
  cmp: number;
  prev_close: number;
  day_open: number;
  day_high: number;
  day_low: number;
  day_change: number;
  day_change_pct: number;
  points: StockPricePoint[];
  updated_at_ist: string;
  source: string;
}

export interface StockAnalysisData {
  stock: StockItem;
  financials: FinancialRow[];
  recommendation: RecommendationScore;
  price_history: StockPricePoint[];
  related_news: NewsItem[];
}

export interface MarketSearchItem {
  ticker: string;
  name: string;
  exchange: "NSE" | "BSE" | "MCX" | string;
  sector: string;
  cmp: number | null;
  source: string;
}

export interface PortfolioHolding {
  ticker: string;
  name: string;
  sector: string;
  broker?: string;
  quantity: number;
  buy_price: number;
  cmp: number;
  prev_close?: number;
  market_cap_category?: string;
  beta?: number;
  invested_value: number;
  current_value: number;
  pnl: number;
  pnl_pct: number;
  day_pnl?: number;
  day_pnl_pct?: number;
  weight_pct: number;
  risk_score: number;
  ai_rating: string;
  ai_score: number;
}

export interface PortfolioMonthlyPnL {
  month: string;
  net_pnl: number;
  profit: number;
  loss: number;
  portfolio_value: number;
}

export interface PortfolioNewsAlert extends NewsItem {
  matched_tickers?: string[];
  matched_scope?: string;
}

export interface PortfolioAnalysis {
  portfolio_name: string;
  total_invested: number;
  current_value: number;
  total_pnl: number;
  total_pnl_pct: number;
  day_pnl: number;
  day_pnl_pct: number;
  risk_score: number;
  risk_level: string;
  diversification_score: number;
  holdings: PortfolioHolding[];
  sector_allocation: Array<{ sector: string; weight_pct: number; value: number }>;
  monthly_pnl?: PortfolioMonthlyPnL[];
  news_alerts?: PortfolioNewsAlert[];
  overexposure_alerts: string[];
  suggestions: string[];
}

export interface IPOItem {
  id: number;
  company: string;
  symbol: string;
  sector: string;
  status: "upcoming" | "open" | "closed";
  issue_price_min: number;
  issue_price_max: number;
  lot_size: number;
  issue_size_cr: number;
  gmp: number;
  prev_gmp?: number;
  gmp_change?: number;
  gmp_updated_at?: string;
  gmp_pct: number;
  min_investment: number;
  lot_price?: number;
  estimated_listing_price: number;
  estimated_listing_gain_per_lot?: number;
  estimated_profit_per_lot?: number;
  qib_subscription: number;
  nii_subscription: number;
  retail_subscription: number;
  total_subscription: number;
  open_date: string;
  close_date: string;
  listing_date: string;
  fundamentals_note: string;
  ipo_rating: "Low Risk" | "Medium Risk" | "High Risk";
  ai_verdict: string;
  should_apply?: "Apply" | "Apply (Listing Gains)" | "Neutral / Wait" | "Avoid" | string;
  ipo_nature?: string;
  allotment_chance?: "High" | "Medium" | "Low";
  allotment_probability_pct?: number | null;
  allotment_note?: string;
}

export interface IPOGmpChangeItem {
  symbol: string;
  company: string;
  status: "upcoming" | "open" | "closed";
  prev_gmp: number;
  gmp: number;
  gmp_change: number;
  gmp_pct: number;
  gmp_updated_at: string;
}

export interface IPOAlertSettings {
  ipo_alerts_enabled: boolean;
  ipo_alert_email: string;
  last_ipo_alert_at: string;
  upcoming_count: number;
  gmp_changes_count: number;
}

export interface IPOAlertSendResult {
  status: string;
  recipient_email: string;
  delivery: string;
  report_date_ist: string;
  upcoming_count: number;
  gmp_changes_count: number;
  preview_text: string;
}

export interface WatchlistItem {
  id: number;
  ticker: string;
  name: string;
  exchange?: string;
  sector: string;
  cmp: number;
  prev_close: number;
  day_change: number;
  day_change_pct: number;
  high_52w: number;
  low_52w: number;
  range_52w_pct: number;
  pe_ratio: number;
  roe: number;
  market_cap_cr: number;
  target_price: number | null;
  notes: string;
  ai_score: number;
  ai_rating: string;
}

export interface WatchlistAlertSettings {
  eod_alerts_enabled: boolean;
  alert_email: string;
  alert_send_time_ist: string;
  last_eod_alert_date: string;
}

export interface WatchlistSendAlertResult {
  status: string;
  recipient_email: string;
  delivery: string;
  report_date_ist: string;
  items_count: number;
  preview_text: string;
}

export interface NewsItem {
  id: number;
  title: string;
  source: string;
  url: string;
  raw_summary: string;
  ai_summary: string;
  sentiment: "Bullish" | "Bearish" | "Neutral";
  sentiment_score: number;
  related_tickers: string;
  tickers?: string[];
  published_at: string;
}

export interface MarketSyncResult {
  status: string;
  source: string;
  stocks_total: number;
  stocks_updated: number;
  indices_updated: number;
  news_added: number;
  errors_count: number;
  last_synced_at: string;
}

export interface MarketCommandCenter {
  current: {
    nature: "Bullish" | "Bearish" | "Neutral";
    nifty_value: number;
    nifty_points: number;
    nifty_pct: number;
    sensex_value: number;
    sensex_points: number;
    sensex_pct: number;
    vix_value: number;
    vix_change: number;
    summary: string;
  };
  yesterday: {
    nature: "Bullish" | "Bearish" | "Neutral";
    nifty_prev_close: number;
    nifty_points: number | null;
    nifty_pct: number | null;
    sensex_prev_close?: number;
    sensex_points: number | null;
    sensex_pct: number | null;
    summary: string;
  };
  tomorrow_outlook: {
    bias: "Bullish" | "Bearish" | "Neutral";
    confidence: "High" | "Medium" | "Low";
    implied_move_pct: number;
    implied_nifty_points: number;
    expected_nifty_low: number;
    expected_nifty_high: number;
    drivers: string[];
    disclaimer: string;
  };
}

export interface IPOOverviewStats {
  open_count: number;
  upcoming_count: number;
  closed_count: number;
  apply_count: number;
  high_allotment_count: number;
}

export interface DashboardData {
  indices: Array<{
    name: string;
    value: number;
    change: number;
    change_pct: number;
    yesterday_change?: number | null;
    yesterday_change_pct?: number | null;
  }>;
  sync_status?: MarketSyncResult | null;
  market_breadth: { advances: number; declines: number; total_tracked: number };
  market_command_center?: MarketCommandCenter;
  ipo_overview?: IPOOverviewStats;
  top_ai_picks: StockItem[];
  top_gainers: StockItem[];
  top_losers?: StockItem[];
  top_20_gainers: StockItem[];
  top_20_losers: StockItem[];
  sector_heatmap: Array<{ sector: string; avg_change_pct: number; stock_count: number }>;
  open_ipos: IPOItem[];
  latest_news: NewsItem[];
}

export interface TenDayMarketPerformance {
  period_sessions: number;
  universe_count: number;
  coverage_count: number;
  unavailable_count: number;
  failed_count: number;
  data_status: "available" | "unavailable";
  top_gainer: {
    ticker: string;
    name: string;
    exchange: string;
    start_date: string;
    end_date: string;
    start_price: number;
    current_price: number;
    change_pct: number;
  } | null;
  top_loser: {
    ticker: string;
    name: string;
    exchange: string;
    start_date: string;
    end_date: string;
    start_price: number;
    current_price: number;
    change_pct: number;
  } | null;
}

export interface ChatResponse {
  reply: string;
  model: string;
  engine: string;
  disclaimer: string;
  referenced_tickers: string[];
  quant_analysis: ChatQuantAnalysis;
}

export interface ChatQuantMetric {
  label: string;
  value: string;
  detail: string;
  tone: "positive" | "negative" | "neutral";
}

export interface ChatQuantAnalysis {
  title: string;
  summary: string;
  metrics: ChatQuantMetric[];
  insights: string[];
  follow_ups: string[];
  quant_checks: string[];
}

export interface MutualFundNavPoint {
  date: string;
  nav: number;
}

export interface MutualFundSipSample {
  months: number;
  monthly_amount?: number;
  invested: number;
  current_value: number;
  profit: number;
  abs_return_pct: number;
}

export interface MutualFundItem {
  scheme_code: number;
  scheme_name: string;
  short_name: string;
  fund_house: string;
  category: string;
  raw_category?: string;
  scheme_type: string;
  isin_growth?: string | null;
  expense_ratio?: number | null;
  latest_nav: number;
  latest_date: string;
  latest_nav_date?: string;
  nav_fetched_at_ist?: string;
  day_change_pct: number;
  return_1m: number | null;
  return_3m: number | null;
  return_6m: number | null;
  return_1y: number | null;
  return_3y: number | null;
  return_5y: number | null;
  volatility_pct: number;
  max_drawdown_pct: number;
  risk_level: string;
  source: string;
}

export interface MutualFundDetail extends MutualFundItem {
  sip_3y_sample?: MutualFundSipSample;
  nav_history: MutualFundNavPoint[];
}

export interface MutualFundSearchItem {
  scheme_code: number;
  scheme_name: string;
}

export interface MarketSessionInfo {
  market: "NSE" | "BSE" | "MCX" | string;
  full_name: string;
  segment: string;
  status: "OPEN" | "PRE-OPEN" | "CLOSED";
  countdown_label: "Closes in" | "Opens in" | string;
  remaining_seconds: number;
  open_time_ist: string;
  close_time_ist: string;
  next_event_at_ist: string;
  session_progress_pct: number;
}

export interface MarketSessionsResponse {
  server_time_ist: string;
  display_time_ist: string;
  markets: MarketSessionInfo[];
}

export interface ZerodhaConnectionStatus {
  configured: boolean;
  connected: boolean;
  profile: {
    user_id: string;
    user_name: string;
    connected_at: string;
  } | null;
}

export interface ZerodhaAccountData {
  profile: { user_id: string; user_name: string; broker: string };
  margins: {
    net?: number;
    available?: Record<string, number>;
    utilised?: Record<string, number>;
  };
  holdings: Array<{
    tradingsymbol: string;
    exchange: string;
    quantity: number;
    average_price: number;
    last_price: number;
    pnl: number;
    day_change_percentage?: number;
  }>;
  positions: {
    net: Array<Record<string, unknown>>;
    day: Array<Record<string, unknown>>;
  };
  orders: Array<{
    order_id: string;
    tradingsymbol: string;
    exchange: string;
    transaction_type: "BUY" | "SELL";
    order_type: string;
    quantity: number;
    filled_quantity: number;
    price: number;
    average_price: number;
    status: string;
    order_timestamp: string;
  }>;
}

export interface ZerodhaQuote {
  exchange: string;
  symbol: string;
  last_price: number;
  timestamp: string | null;
  depth: {
    buy: Array<{ price: number; quantity: number; orders: number }>;
    sell: Array<{ price: number; quantity: number; orders: number }>;
  };
}

export interface ZerodhaOrderResult {
  order_id: string;
  status: "submitted";
  message: string;
  reference_ltp: number;
}
