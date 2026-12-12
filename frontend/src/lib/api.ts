import { useAppStore } from "@/store/useAppStore";
import type {
  PortfolioHistorySnapshot,
  TrackedMutualFund,
} from "@/store/useAppStore";
import type {
  AdminStockCreatePayload,
  AdminUserCreatePayload,
  AdminUserItem,
  AdminUserListResponse,
  AdminUserUpdatePayload,
  AIModelOption,
  AuthResponse,
  ChatResponse,
  DashboardData,
  IPOAlertSendResult,
  IPOAlertSettings,
  IPOGmpChangeItem,
  IPOItem,
  IntradayChartData,
  MarketSearchItem,
  MarketSessionsResponse,
  MarketSyncResult,
  MutualFundDetail,
  MutualFundItem,
  MutualFundSearchItem,
  NewsItem,
  PortfolioAnalysis,
  RegisterSendOtpResponse,
  RegisterVerifyResponse,
  ScannerAdvisory,
  SmtpConfigResponse,
  SmtpConfigUpdatePayload,
  StockAnalysisData,
  StockItem,
  TenDayMarketPerformance,
  UserProfile,
  WatchlistAlertSettings,
  WatchlistItem,
  WatchlistSendAlertResult,
  ZerodhaAccountData,
  ZerodhaConnectionStatus,
  ZerodhaOrderResult,
  ZerodhaQuote,
} from "./types";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "/api/v1";

function getCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(new RegExp(`(^| )${name}=([^;]+)`));
  return match ? decodeURIComponent(match[2]) : null;
}

let refreshPromise: Promise<string | null> | null = null;

async function tryRefreshAccessToken(): Promise<string | null> {
  const { refreshToken, setAuth, logout } = useAppStore.getState();
  if (!refreshToken) {
    logout();
    return null;
  }

  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await fetch(`${API_BASE}/auth/refresh`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refresh_token: refreshToken }),
          credentials: "include",
        });
        if (!res.ok) {
          logout();
          return null;
        }
        const data = (await res.json()) as AuthResponse;
        setAuth(data.access_token, data.refresh_token, data.user);
        return data.access_token;
      } catch {
        logout();
        return null;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

async function apiRequest<T>(path: string, options: RequestInit = {}, allowRetry = true): Promise<T> {
  const token = useAppStore.getState().accessToken;
  const csrf = getCookie("csrf_token");
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  if (csrf && options.method && !["GET", "HEAD"].includes(options.method.toUpperCase())) {
    headers["X-CSRF-Token"] = csrf;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: "include",
  });

  if (res.status === 401 && allowRetry && path !== "/auth/login" && path !== "/auth/refresh") {
    const newToken = await tryRefreshAccessToken();
    if (newToken) {
      return apiRequest<T>(path, options, false);
    }
  }

  if (!res.ok) {
    if (res.status === 401 && path !== "/auth/login") {
      useAppStore.getState().logout();
    }
    const errBody = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(errBody.detail || `API Error ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const marketApi = {
  getDashboard: () => apiRequest<DashboardData>("/dashboard"),
  getTenDayMarketPerformance: () =>
    apiRequest<TenDayMarketPerformance>("/market-performance/10d"),
  listStocks: (q?: string, sector?: string) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (sector && sector !== "All") params.set("sector", sector);
    const qs = params.toString();
    return apiRequest<{ count: number; sectors: string[]; items: StockItem[] }>(
      `/stocks${qs ? `?${qs}` : ""}`
    );
  },
  searchUniverse: (q: string, exchange: "ALL" | "NSE" | "BSE" | "MCX" = "ALL") =>
    apiRequest<{ count: number; query: string; exchange: string; items: MarketSearchItem[] }>(
      `/stocks/search?q=${encodeURIComponent(q)}&exchange=${encodeURIComponent(exchange)}`
    ),
  analyzeStock: (
    ticker: string,
    exchange: "AUTO" | "NSE" | "BSE" | "MCX" = "AUTO",
    refresh = false
  ) => {
    const params = new URLSearchParams();
    if (exchange && exchange !== "AUTO") params.set("exchange", exchange);
    if (refresh) params.set("refresh", "true");
    const qs = params.toString();
    return apiRequest<StockAnalysisData>(
      `/analysis/${encodeURIComponent(ticker.toUpperCase())}${qs ? `?${qs}` : ""}`
    );
  },
  getStockIntraday: (
    ticker: string,
    exchange: "AUTO" | "NSE" | "BSE" | "MCX" = "AUTO",
    timeframe: "1m" | "1D" = "1m"
  ) => {
    const params = new URLSearchParams();
    if (exchange && exchange !== "AUTO") params.set("exchange", exchange);
    params.set("timeframe", timeframe);
    return apiRequest<IntradayChartData>(
      `/analysis/${encodeURIComponent(ticker.toUpperCase())}/intraday?${params.toString()}`
    );
  },

  getPortfolio: () => apiRequest<PortfolioAnalysis>("/portfolio"),
  getZerodhaStatus: () => apiRequest<ZerodhaConnectionStatus>("/broker/zerodha/status"),
  connectZerodha: () =>
    apiRequest<{ login_url: string }>("/broker/zerodha/connect", { method: "POST" }),
  getZerodhaAccount: () =>
    apiRequest<ZerodhaAccountData>("/broker/zerodha/account"),
  getZerodhaQuote: (exchange: string, symbol: string) => {
    const params = new URLSearchParams({ exchange, symbol });
    return apiRequest<ZerodhaQuote>(`/broker/zerodha/quote?${params.toString()}`);
  },
  placeZerodhaOrder: (payload: {
    exchange: "NSE" | "BSE";
    symbol: string;
    transaction_type: "BUY" | "SELL";
    quantity: number;
    limit_price: number;
    expected_ltp: number;
    confirmed: boolean;
  }) =>
    apiRequest<ZerodhaOrderResult>("/broker/zerodha/orders", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  disconnectZerodha: () =>
    apiRequest<{ connected: false; broker_session_invalidated: boolean }>(
      "/broker/zerodha/connection",
      { method: "DELETE" }
    ),
  getPortfolioHistory: async (userId: number) => {
    const response = await apiRequest<{
      items: Array<{
        snapshot_date: string;
        current_value: number;
        invested_amount: number;
        holdings: Array<{
          ticker: string;
          cmp: number;
          current_value: number;
          quantity: number;
        }>;
      }>;
    }>("/portfolio/history");
    return response.items.map((item) => ({
      userId,
      date: item.snapshot_date,
      currentValue: item.current_value,
      investedAmount: item.invested_amount,
      holdings: item.holdings.map((holding) => ({
        ticker: holding.ticker,
        cmp: holding.cmp,
        currentValue: holding.current_value,
        quantity: holding.quantity,
      })),
    }));
  },
  syncPortfolioHistory: (items: PortfolioHistorySnapshot[]) =>
    apiRequest<{ items: unknown[] }>("/portfolio/history", {
      method: "PUT",
      body: JSON.stringify({
        items: items.map((item) => ({
          snapshot_date: item.date,
          current_value: item.currentValue,
          invested_amount: item.investedAmount,
          holdings: item.holdings?.map((holding) => ({
            ticker: holding.ticker,
            cmp: holding.cmp,
            current_value: holding.currentValue,
            quantity: holding.quantity,
          })) ?? [],
        })),
      }),
    }),
  getTrackedMutualFunds: () =>
    apiRequest<{ funds: TrackedMutualFund[] }>("/portfolio/mutual-funds"),
  syncTrackedMutualFunds: (funds: TrackedMutualFund[]) =>
    apiRequest<{ funds: TrackedMutualFund[] }>("/portfolio/mutual-funds", {
      method: "PUT",
      body: JSON.stringify({ funds }),
    }),
  syncPortfolio: () =>
    apiRequest<PortfolioAnalysis>("/portfolio/sync", { method: "POST" }),
  uploadPortfolioCsv: (csv_content: string) =>
    apiRequest<PortfolioAnalysis>("/portfolio/upload-csv", {
      method: "POST",
      body: JSON.stringify({ csv_content }),
    }),
  addHolding: (ticker: string, quantity: number, buy_price: number) =>
    apiRequest<PortfolioAnalysis>("/portfolio/holdings", {
      method: "POST",
      body: JSON.stringify({ ticker, quantity, buy_price }),
    }),
  deleteHolding: (ticker: string) =>
    apiRequest<PortfolioAnalysis>(`/portfolio/holdings/${encodeURIComponent(ticker)}`, {
      method: "DELETE",
    }),
  sendPortfolioAlertNow: (recipient_email?: string) =>
    apiRequest<{
      status: string;
      recipient_email: string;
      delivery: string;
      report_date_ist: string;
      items_count: number;
      news_count: number;
      preview_text: string;
    }>("/portfolio/alerts/send-now", {
      method: "POST",
      body: JSON.stringify(recipient_email ? { recipient_email } : {}),
    }),

  listIpos: (status?: string, refresh = false) => {
    const params = new URLSearchParams();
    if (status && status !== "all") params.set("status", status);
    if (refresh) params.set("refresh", "true");
    const qs = params.toString();
    return apiRequest<{
      date?: string;
      synced_at?: string;
      source?: string;
      count: number;
      counts: Record<string, number>;
      gmp_changes?: IPOGmpChangeItem[];
      items: IPOItem[];
    }>(`/ipo${qs ? `?${qs}` : ""}`);
  },
  syncIpos: (status?: string) => {
    const params = new URLSearchParams();
    if (status && status !== "all") params.set("status", status);
    const qs = params.toString();
    return apiRequest<{
      date?: string;
      synced_at?: string;
      source?: string;
      synced?: number;
      count: number;
      counts: Record<string, number>;
      gmp_changes?: IPOGmpChangeItem[];
      items: IPOItem[];
    }>(`/ipo/sync${qs ? `?${qs}` : ""}`, { method: "POST" });
  },
  getIpoAlerts: () => apiRequest<IPOAlertSettings>("/ipo/alerts"),
  updateIpoAlerts: (payload: { ipo_alerts_enabled: boolean; ipo_alert_email: string }) =>
    apiRequest<IPOAlertSettings>("/ipo/alerts", {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  sendIpoAlertNow: (recipient_email?: string) =>
    apiRequest<IPOAlertSendResult>("/ipo/alerts/send-now", {
      method: "POST",
      body: JSON.stringify(recipient_email ? { recipient_email } : {}),
    }),

  getWatchlist: (exchange?: string) => {
    const qs = exchange && exchange !== "ALL" ? `?exchange=${encodeURIComponent(exchange)}` : "";
    return apiRequest<{ count: number; exchange?: string; items: WatchlistItem[] }>(`/watchlist${qs}`);
  },
  addToWatchlist: (
    ticker: string,
    target_price?: number,
    notes = "",
    exchange: "AUTO" | "NSE" | "BSE" | "MCX" = "AUTO"
  ) =>
    apiRequest<{ count: number; items: WatchlistItem[] }>("/watchlist", {
      method: "POST",
      body: JSON.stringify({ ticker, exchange, target_price: target_price || null, notes }),
    }),
  syncWatchlist: () =>
    apiRequest<{ synced: number; count: number; items: WatchlistItem[] }>("/watchlist/sync", {
      method: "POST",
    }),
  getWatchlistAlerts: () => apiRequest<WatchlistAlertSettings>("/watchlist/alerts"),
  updateWatchlistAlerts: (payload: {
    eod_alerts_enabled: boolean;
    alert_email: string;
    alert_send_time_ist: string;
  }) =>
    apiRequest<WatchlistAlertSettings>("/watchlist/alerts", {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  sendWatchlistAlertNow: (recipient_email?: string) =>
    apiRequest<WatchlistSendAlertResult>("/watchlist/alerts/send-now", {
      method: "POST",
      body: JSON.stringify(recipient_email ? { recipient_email } : {}),
    }),
  removeFromWatchlist: (ticker: string) =>
    apiRequest<{ count: number; items: WatchlistItem[] }>(
      `/watchlist/${encodeURIComponent(ticker)}`,
      { method: "DELETE" }
    ),

  scanStocks: (filters: Record<string, string | number | undefined>) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => {
      if (v !== undefined && v !== "" && v !== "All") {
        params.set(k, String(v));
      }
    });
    const qs = params.toString();
    return apiRequest<{
      count: number;
      preset?: string;
      sectors: string[];
      advisory?: ScannerAdvisory;
      items: StockItem[];
    }>(`/scanner${qs ? `?${qs}` : ""}`);
  },

  getNews: (
    source?: string,
    sentiment?: string,
    refresh = false,
    options?: { q?: string; ticker?: string; todayOnly?: boolean; limit?: number }
  ) => {
    const params = new URLSearchParams();
    if (source && source !== "All") params.set("source", source);
    if (sentiment && sentiment !== "All") params.set("sentiment", sentiment);
    if (refresh) params.set("refresh", "true");
    if (options?.q) params.set("q", options.q);
    if (options?.ticker) params.set("ticker", options.ticker);
    if (options?.todayOnly !== undefined) params.set("today_only", String(options.todayOnly));
    if (options?.limit) params.set("limit", String(options.limit));
    const qs = params.toString();
    return apiRequest<{
      date?: string;
      total: number;
      sentiment_summary: { bullish: number; bearish: number; neutral: number };
      source_counts?: Record<string, number>;
      sources: string[];
      items: NewsItem[];
    }>(`/news${qs ? `?${qs}` : ""}`);
  },
  syncNews: (limit = 50) =>
    apiRequest<{
      date?: string;
      total: number;
      added?: number;
      sentiment_summary: { bullish: number; bearish: number; neutral: number };
      source_counts?: Record<string, number>;
      sources: string[];
      items: NewsItem[];
    }>(`/news/sync?limit=${limit}`, { method: "POST" }),

  listMutualFunds: (category?: string, q?: string, refresh = false) => {
    const params = new URLSearchParams();
    if (category && category !== "All") params.set("category", category);
    if (q) params.set("q", q);
    if (refresh) params.set("refresh", "true");
    const qs = params.toString();
    return apiRequest<{
      count: number;
      categories: string[];
      source: string;
      as_of_ist: string | null;
      items: MutualFundItem[];
    }>(`/mutual-funds${qs ? `?${qs}` : ""}`);
  },
  searchMutualFunds: (q: string, limit = 20) =>
    apiRequest<{ count: number; query: string; items: MutualFundSearchItem[] }>(
      `/mutual-funds/search?q=${encodeURIComponent(q)}&limit=${limit}`
    ),
  getMutualFundDetail: (schemeCode: number, forceRefresh = false) =>
    apiRequest<MutualFundDetail>(
      `/mutual-funds/${schemeCode}${forceRefresh ? "?force_refresh=true" : ""}`
    ),
  resolveMutualFundPurchaseNav: (schemeCode: number, investedOn: string, amount: number) =>
    apiRequest<{
      scheme_code: number;
      invested_on: string;
      resolved_nav_date: string;
      purchase_nav: number;
      units: number;
    }>("/mutual-funds/purchase-nav", {
      method: "POST",
      body: JSON.stringify({ scheme_code: schemeCode, invested_on: investedOn, amount }),
    }),
  refreshMutualFundNavs: (schemeCodes: number[]) =>
    apiRequest<{
      items: MutualFundDetail[];
      curated_funds: MutualFundItem[];
      categories: string[];
      as_of_ist: string;
    }>("/mutual-funds/refresh", {
      method: "POST",
      body: JSON.stringify({ scheme_codes: schemeCodes }),
    }),

  getMarketSessions: () => apiRequest<MarketSessionsResponse>("/market/sessions"),

  chatAdvisor: (
    message: string,
    model: AIModelOption = "gemini",
    history: Array<{ role: "user" | "assistant"; content: string }> = [],
    options: { portfolioContext?: boolean; deepQuant?: boolean } = {}
  ) =>
    apiRequest<ChatResponse>("/chat", {
      method: "POST",
      body: JSON.stringify({
        message,
        model,
        history,
        portfolio_context: options.portfolioContext ?? true,
        deep_quant: options.deepQuant ?? false,
      }),
    }),

  login: (username: string, password: string) =>
    apiRequest<AuthResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }),
  requestRegisterOtp: (email: string, full_name: string, password: string) =>
    apiRequest<RegisterSendOtpResponse>("/auth/register/request-otp", {
      method: "POST",
      body: JSON.stringify({ email, full_name, password }),
    }),
  verifyRegisterOtp: (email: string, otp: string) =>
    apiRequest<RegisterVerifyResponse>("/auth/register/verify-otp", {
      method: "POST",
      body: JSON.stringify({ email, otp }),
    }),
  getMe: () => apiRequest<UserProfile>("/auth/me"),
  updatePreferences: (prefs: Partial<UserProfile>) =>
    apiRequest<UserProfile>("/auth/preferences", {
      method: "PATCH",
      body: JSON.stringify(prefs),
    }),
  updateProfileImage: (profileImage: string | null) =>
    apiRequest<UserProfile>("/auth/profile-image", {
      method: "PUT",
      body: JSON.stringify({ profile_image: profileImage }),
    }),
  listAdminUsers: () => apiRequest<AdminUserListResponse>("/admin/users"),
  createAdminUser: (payload: AdminUserCreatePayload) =>
    apiRequest<AdminUserItem>("/admin/users", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateAdminUser: (userId: number, payload: AdminUserUpdatePayload) =>
    apiRequest<AdminUserItem>(`/admin/users/${userId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteAdminUser: (userId: number) =>
    apiRequest<{ deleted: boolean; user_id: number; username: string }>(`/admin/users/${userId}`, {
      method: "DELETE",
    }),
  listAdminStocks: () =>
    apiRequest<{ count: number; items: StockItem[] }>("/admin/stocks"),
  createAdminStock: (payload: AdminStockCreatePayload) =>
    apiRequest<StockItem>("/admin/stocks", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  deleteAdminStock: (ticker: string) =>
    apiRequest<{ deleted: boolean; ticker: string }>(
      `/admin/stocks/${encodeURIComponent(ticker)}`,
      { method: "DELETE" }
    ),
  getSmtpConfig: () => apiRequest<SmtpConfigResponse>("/admin/smtp"),
  updateSmtpConfig: (payload: SmtpConfigUpdatePayload) =>
    apiRequest<SmtpConfigResponse>("/admin/smtp", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  testSmtpConfig: (recipient_email: string) =>
    apiRequest<{ status: string; delivery: string; recipient_email: string }>("/admin/smtp/test", {
      method: "POST",
      body: JSON.stringify({ recipient_email }),
    }),
  health: () =>
    apiRequest<{
      status: string;
      service: string;
      version: string;
      database: string;
      cache: string;
      ollama: string;
      gemini?: string;
    }>("/health"),

  syncMarket: (includeNews = true) =>
    apiRequest<MarketSyncResult>(`/market/sync?include_news=${includeNews}`, {
      method: "POST",
    }),

  syncSingleStock: (ticker: string) =>
    apiRequest<{ status: string; stock: StockItem }>(
      `/market/sync/${encodeURIComponent(ticker.toUpperCase())}`,
      { method: "POST" }
    ),

  getSyncStatus: () =>
    apiRequest<{
      auto_sync_enabled: boolean;
      live_rss_enabled: boolean;
      sync_interval_seconds: number;
      last_sync: MarketSyncResult | null;
    }>("/market/sync-status"),
};
