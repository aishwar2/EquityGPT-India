export interface UserProfile {
  id: number;
  email: string;
  full_name: string;
  auth_provider: string;
  preferred_model: "llama3.2" | "qwen2.5";
  risk_profile: "conservative" | "moderate" | "aggressive";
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
  preferred_model?: "llama3.2" | "qwen2.5";
  risk_profile?: "conservative" | "moderate" | "aggressive";
  is_active?: boolean;
  is_admin?: boolean;
}

export interface AdminUserUpdatePayload {
  full_name?: string;
  password?: string;
  preferred_model?: "llama3.2" | "qwen2.5";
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

export interface StockAnalysisData {
  stock: StockItem;
  financials: FinancialRow[];
  recommendation: RecommendationScore;
  price_history: Array<{
    month: string;
    price: number;
    dma_50: number;
    dma_200: number;
    mid_band: number;
  }>;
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
  quantity: number;
  buy_price: number;
  cmp: number;
  invested_value: number;
  current_value: number;
  pnl: number;
  pnl_pct: number;
  weight_pct: number;
  risk_score: number;
  ai_rating: string;
  ai_score: number;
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
  estimated_listing_price: number;
  estimated_listing_gain_per_lot?: number;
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

export interface DashboardData {
  indices: Array<{ name: string; value: number; change: number; change_pct: number }>;
  sync_status?: MarketSyncResult | null;
  market_breadth: { advances: number; declines: number; total_tracked: number };
  top_ai_picks: StockItem[];
  top_gainers: StockItem[];
  sector_heatmap: Array<{ sector: string; avg_change_pct: number; stock_count: number }>;
  open_ipos: IPOItem[];
  latest_news: NewsItem[];
}

export interface ChatResponse {
  reply: string;
  model: string;
  engine: string;
  disclaimer: string;
  referenced_tickers: string[];
}
