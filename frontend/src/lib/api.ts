import type {
  AuthResponse,
  ChatResponse,
  DashboardData,
  IPOItem,
  MarketSyncResult,
  NewsItem,
  PortfolioAnalysis,
  StockAnalysisData,
  StockItem,
  UserProfile,
  WatchlistItem,
} from "./types";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "/api/v1";

function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem("marketmitra-store");
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.state?.accessToken || null;
  } catch {
    return null;
  }
}

function getCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(new RegExp(`(^| )${name}=([^;]+)`));
  return match ? decodeURIComponent(match[2]) : null;
}

async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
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

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(errBody.detail || `API Error ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const marketApi = {
  getDashboard: () => apiRequest<DashboardData>("/dashboard"),
  listStocks: (q?: string, sector?: string) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (sector && sector !== "All") params.set("sector", sector);
    const qs = params.toString();
    return apiRequest<{ count: number; sectors: string[]; items: StockItem[] }>(
      `/stocks${qs ? `?${qs}` : ""}`
    );
  },
  analyzeStock: (ticker: string) =>
    apiRequest<StockAnalysisData>(`/analysis/${encodeURIComponent(ticker.toUpperCase())}`),

  getPortfolio: () => apiRequest<PortfolioAnalysis>("/portfolio"),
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

  listIpos: (status?: string) =>
    apiRequest<{ count: number; counts: Record<string, number>; items: IPOItem[] }>(
      `/ipo${status && status !== "all" ? `?status=${encodeURIComponent(status)}` : ""}`
    ),

  getWatchlist: () => apiRequest<{ count: number; items: WatchlistItem[] }>("/watchlist"),
  addToWatchlist: (ticker: string, target_price?: number, notes = "") =>
    apiRequest<{ count: number; items: WatchlistItem[] }>("/watchlist", {
      method: "POST",
      body: JSON.stringify({ ticker, target_price: target_price || null, notes }),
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
    return apiRequest<{ count: number; preset?: string; sectors: string[]; items: StockItem[] }>(
      `/scanner${qs ? `?${qs}` : ""}`
    );
  },

  getNews: (source?: string, sentiment?: string) => {
    const params = new URLSearchParams();
    if (source && source !== "All") params.set("source", source);
    if (sentiment && sentiment !== "All") params.set("sentiment", sentiment);
    const qs = params.toString();
    return apiRequest<{
      total: number;
      sentiment_summary: { bullish: number; bearish: number; neutral: number };
      sources: string[];
      items: NewsItem[];
    }>(`/news${qs ? `?${qs}` : ""}`);
  },

  chatAdvisor: (message: string, model: "llama3.2" | "qwen2.5" = "llama3.2") =>
    apiRequest<ChatResponse>("/chat", {
      method: "POST",
      body: JSON.stringify({ message, model }),
    }),

  login: (email: string, password: string) =>
    apiRequest<AuthResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  register: (email: string, full_name: string, password: string) =>
    apiRequest<AuthResponse>("/auth/register", {
      method: "POST",
      body: JSON.stringify({ email, full_name, password }),
    }),
  demoLogin: () =>
    apiRequest<AuthResponse>("/auth/demo", {
      method: "POST",
    }),
  googleAuth: (email: string, full_name: string) =>
    apiRequest<AuthResponse>("/auth/google", {
      method: "POST",
      body: JSON.stringify({ email, full_name }),
    }),
  updatePreferences: (prefs: Partial<UserProfile>) =>
    apiRequest<UserProfile>("/auth/preferences", {
      method: "PATCH",
      body: JSON.stringify(prefs),
    }),
  health: () =>
    apiRequest<{
      status: string;
      service: string;
      version: string;
      database: string;
      cache: string;
      ollama: string;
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
