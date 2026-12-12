"use client";

import React, { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  Bell,
  Bot,
  Bookmark,
  Briefcase,
  ChevronRight,
  Filter,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  Newspaper,
  Rocket,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  RefreshCw,
  TrendingUp,
  X,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { LoginGate } from "@/components/layout/LoginGate";
import { MarketCountdowns } from "@/components/layout/MarketCountdowns";
import { Button } from "@/components/ui/button";
import { marketApi } from "@/lib/api";
import type { MarketSearchItem } from "@/lib/types";
import { cn, formatINR } from "@/lib/utils";
import { useAppStore } from "@/store/useAppStore";

const DashboardAIChat = dynamic(
  () => import("@/components/advisor/DashboardAIChat").then((module) => module.DashboardAIChat),
  { ssr: false }
);

const NAV_ITEMS = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/trade", label: "Live Trade", icon: Activity },
  { href: "/analysis", label: "Stock Analysis", icon: TrendingUp },
  { href: "/portfolio", label: "Portfolio Analyzer", icon: Briefcase },
  { href: "/ipo", label: "IPO Tracker", icon: Rocket },
  { href: "/mutual-funds", label: "Mutual Funds", icon: Landmark },
  { href: "/news", label: "Market News", icon: Newspaper },
  { href: "/advisor", label: "AI Assistant", icon: Bot },
  { href: "/scanner", label: "Market Scanner", icon: Filter },
  { href: "/watchlist", label: "Watchlist", icon: Bookmark },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const theme = useAppStore((state) => state.theme);
  const accessToken = useAppStore((state) => state.accessToken);
  const refreshToken = useAppStore((state) => state.refreshToken);
  const user = useAppStore((state) => state.user);
  const profileImage = useAppStore((state) => state.profileImage);
  const logout = useAppStore((state) => state.logout);
  const selectedModel = useAppStore((state) => state.selectedModel);
  const setActiveTicker = useAppStore((state) => state.setActiveTicker);
  const hasHydrated = useAppStore((state) => state.hasHydrated);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchSuggestions, setSearchSuggestions] = useState<MarketSearchItem[]>([]);
  const [showSearchDropdown, setShowSearchDropdown] = useState(false);
  const [searchingUniverse, setSearchingUniverse] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [chatLoaded, setChatLoaded] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatPrompt, setChatPrompt] = useState<string | undefined>();
  const [sessionVerified, setSessionVerified] = useState(false);
  const [quickSyncing, setQuickSyncing] = useState(false);
  const [quickSyncNotice, setQuickSyncNotice] = useState("");
  const [portfolioNewsCount, setPortfolioNewsCount] = useState(0);
  const closeChat = useCallback(() => setChatOpen(false), []);

  useEffect(() => {
    function handleOpenAdvisor(event: Event) {
      const prompt = (event as CustomEvent<string>).detail;
      setChatPrompt(prompt);
      setChatOpen(true);
      setChatLoaded(true);
    }
    window.addEventListener("marketmitra:open-ai", handleOpenAdvisor);
    return () => window.removeEventListener("marketmitra:open-ai", handleOpenAdvisor);
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", handleEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleEscape);
    };
  }, [mobileOpen]);

  useEffect(() => {
    function handlePortfolioNewsCount(event: Event) {
      const count = (event as CustomEvent<number>).detail;
      if (Number.isFinite(count) && count >= 0) setPortfolioNewsCount(count);
    }
    window.addEventListener("marketmitra:portfolio-news-count", handlePortfolioNewsCount);
    return () => window.removeEventListener("marketmitra:portfolio-news-count", handlePortfolioNewsCount);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
  }, [theme]);

  useEffect(() => {
    if (!hasHydrated) return;

    const currentUser = useAppStore.getState().user;
    if (!accessToken || !currentUser || currentUser.email === "demo@marketmitra.ai") {
      if (currentUser?.email === "demo@marketmitra.ai") {
        useAppStore.getState().logout();
      }
      setSessionVerified(true);
      return;
    }

    // Render immediately from persisted session, and validate token silently in the background
    setSessionVerified(true);

    let cancelled = false;
    marketApi
      .getMe()
      .then((profile) => {
        if (cancelled) return;
        const state = useAppStore.getState();
        if (state.accessToken && state.refreshToken) {
          state.setAuth(state.accessToken, state.refreshToken, profile);
        }
      })
      .catch(() => {
        if (cancelled) return;
        useAppStore.getState().logout();
      });

    return () => {
      cancelled = true;
    };
  }, [hasHydrated, accessToken, refreshToken]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!showSearchDropdown || q.length < 1 || !accessToken) {
      setSearchSuggestions([]);
      setSearchingUniverse(false);
      return;
    }
    setSearchingUniverse(true);
    const timer = setTimeout(() => {
      marketApi
        .searchUniverse(q, "ALL")
        .then((res) => setSearchSuggestions(res.items))
        .catch(() => setSearchSuggestions([]))
        .finally(() => setSearchingUniverse(false));
    }, 200);
    return () => clearTimeout(timer);
  }, [searchQuery, showSearchDropdown, accessToken]);

  function navigateToAnalysis(tickerSymbol: string, exchange?: string) {
    const clean = tickerSymbol.trim().toUpperCase();
    if (!clean) return;
    setActiveTicker(clean);
    setSearchQuery("");
    setSearchSuggestions([]);
    setShowSearchDropdown(false);
    const exchParam =
      exchange && ["NSE", "BSE", "MCX"].includes(exchange.toUpperCase())
        ? `&exchange=${encodeURIComponent(exchange.toUpperCase())}`
        : "";
    router.push(`/analysis?ticker=${encodeURIComponent(clean)}${exchParam}`);
  }

  function handleQuickSearch(e: React.FormEvent) {
    e.preventDefault();
    const raw = searchQuery.trim();
    if (!raw) return;
    const exactMatch = searchSuggestions.find(
      (s) => s.ticker.toUpperCase() === raw.toUpperCase()
    );
    if (exactMatch) {
      navigateToAnalysis(exactMatch.ticker, exactMatch.exchange);
      return;
    }
    if (searchSuggestions.length > 0 && raw.includes(" ")) {
      navigateToAnalysis(searchSuggestions[0].ticker, searchSuggestions[0].exchange);
      return;
    }
    navigateToAnalysis(raw);
  }

  async function handleQuickSync() {
    setQuickSyncing(true);
    setQuickSyncNotice("");
    try {
      const result = await marketApi.syncMarket(true);
      setQuickSyncNotice(
        result.stocks_updated > 0 || result.indices_updated > 0
          ? `Synced ${result.stocks_updated} stocks and ${result.indices_updated} indices.`
          : "No new market data was available."
      );
      window.dispatchEvent(new Event("marketmitra:refresh-dashboard"));
      router.refresh();
    } catch (error) {
      setQuickSyncNotice(error instanceof Error ? error.message : "Market sync failed.");
    } finally {
      setQuickSyncing(false);
    }
  }

  if (!hasHydrated || !sessionVerified) {
    return (
      <div className="min-h-screen bg-background gradient-mesh text-foreground flex items-center justify-center p-6">
        <div className="glass-card rounded-2xl px-6 py-5 flex items-center gap-3 text-sm text-muted-foreground">
          <Activity className="h-5 w-5 text-sky-500 dark:text-sky-400 animate-pulse" />
          <span>Initializing MarketMitra AI...</span>
        </div>
      </div>
    );
  }

  if (!accessToken || !user) {
    return <LoginGate initialMode={pathname === "/register" ? "register" : "login"} />;
  }

  const isPrimaryAdmin = Boolean(
    user.is_admin && user.email.trim().toLowerCase() === "aishwar"
  );
  const navItems = isPrimaryAdmin
    ? [...NAV_ITEMS, { href: "/admin", label: "Admin Users", icon: ShieldCheck }]
    : NAV_ITEMS;
  const userInitials = user.full_name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join("")
    .toUpperCase();

  return (
    <div className="min-h-screen bg-background gradient-mesh text-foreground flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-60 lg:flex-col lg:fixed lg:inset-y-0 border-r border-[#cbe0ee] bg-[#f4f7fb]/95 backdrop-blur-md z-30">
        <div className="border-b border-[#cbe0ee] p-3.5">
          <div className="flex items-center gap-3 rounded-xl border border-[#cbe0ee] bg-[#fafdfe] p-3">
            {profileImage ? (
              <Image src={profileImage} alt="" width={44} height={44} unoptimized className="h-11 w-11 shrink-0 rounded-full object-cover ring-2 ring-blue-100" />
            ) : (
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-blue-600 text-sm font-extrabold text-white ring-2 ring-blue-100">
                {userInitials || "AY"}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <p className="truncate text-base font-bold text-slate-900">{user.full_name}</p>
                <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
              </div>
              <p className="truncate text-sm font-medium text-sky-700">Core Equity</p>
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-0 p-2.5 overflow-y-auto">
          {navItems.map((item) => {
            const active = pathname === item.href;
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "group flex items-center justify-between rounded-lg px-3 py-1.5 text-sm font-medium transition-all",
                  active
                    ? "bg-[#dceefb] text-sky-700 border border-[#b6dbf2] shadow-sm"
                    : "text-slate-600 hover:bg-[#e5f3fc] hover:text-slate-900"
                )}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className={cn("h-4 w-4", active ? "text-sky-600 dark:text-sky-400" : "text-muted-foreground group-hover:text-foreground")} />
                  {item.label}
                </span>
                <span className="flex items-center gap-2">
                  {item.href === "/news" && portfolioNewsCount > 0 && (
                    <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">{portfolioNewsCount}</span>
                  )}
                  {active && <ChevronRight className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />}
                </span>
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-border p-4 space-y-3">
          <div className="rounded-xl border border-border bg-secondary/40 p-3">
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">AI Engine</span>
              <span className="inline-flex items-center gap-1 font-semibold text-sky-600 dark:text-sky-400">
                <span className="h-1.5 w-1.5 rounded-full bg-sky-500 dark:bg-sky-400 animate-pulse" />
                {selectedModel === "gemini"
                  ? "Gemini AI"
                  : selectedModel === "qwen2.5"
                    ? "Qwen 2.5"
                    : "Llama 3.2"}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Gemini + Grounded DB Quant RAG
            </p>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-secondary/30 px-3 py-2.5">
            <div className="flex-1 min-w-0">
              <p className="truncate text-xs font-semibold text-foreground">{user.full_name}</p>
              <p className="mt-0.5 truncate text-[10px] font-semibold text-sky-700 dark:text-sky-400">
                Pro Quant · Verified
              </p>
            </div>
            <button
              onClick={logout}
              title="Sign out"
              aria-label="Sign out"
              className="shrink-0 rounded-lg p-1.5 text-muted-foreground hover:bg-secondary hover:text-rose-400"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-10 flex h-[100dvh] w-72 max-w-[82vw] flex-col bg-card/95 backdrop-blur-xl border-r border-border p-4">
            <div className="flex items-center justify-between pb-4 border-b border-border">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 to-blue-600 text-white">
                  <Activity className="h-4 w-4 stroke-[2.5]" />
                </div>
                <div>
                  <p className="text-sm font-bold leading-tight">MarketMitra AI</p>
                  <p className="text-[10px] font-medium text-sky-600 dark:text-sky-400">NSE · BSE Terminal</p>
                </div>
              </div>
              <button
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation menu"
                className="min-h-11 min-w-11 rounded-lg p-2.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="mt-3 flex-1 space-y-0 overflow-y-auto">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    className={cn(
                      "flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                      active
                        ? "bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30"
                        : "text-muted-foreground hover:bg-secondary/70 hover:text-foreground"
                    )}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4" />
                      {item.label}
                    </span>
                    <span className="flex items-center gap-2">
                      {item.href === "/news" && portfolioNewsCount > 0 && (
                        <span className="rounded-md bg-secondary px-1.5 py-0.5 text-[10px] font-bold text-muted-foreground">{portfolioNewsCount}</span>
                      )}
                      {active && <ChevronRight className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />}
                    </span>
                  </Link>
                );
              })}
            </nav>
            <div className="border-t border-border pt-3 space-y-2.5">
              <div className="rounded-xl border border-border bg-secondary/40 px-3 py-2 flex items-center justify-between text-xs">
                <span className="text-muted-foreground">AI Engine</span>
                <span className="inline-flex items-center gap-1 font-semibold text-sky-600 dark:text-sky-400">
                  <span className="h-1.5 w-1.5 rounded-full bg-sky-500 dark:bg-sky-400 animate-pulse" />
                  {selectedModel === "gemini"
                    ? "Gemini AI"
                    : selectedModel === "qwen2.5"
                      ? "Qwen 2.5"
                      : "Llama 3.2"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-secondary/30 px-3 py-2.5">
                <div className="flex-1 min-w-0">
                  <p className="truncate text-xs font-semibold text-foreground">{user.full_name}</p>
                  <p className="mt-0.5 truncate text-[10px] font-semibold text-sky-700 dark:text-sky-400">
                    Pro Quant · Verified
                  </p>
                </div>
                <button
                  onClick={() => {
                    setMobileOpen(false);
                    logout();
                  }}
                  title="Sign out"
                  aria-label="Sign out"
                  className="shrink-0 rounded-lg p-2 text-muted-foreground hover:bg-secondary hover:text-rose-400"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-60 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-2 border-b border-[#cbe0ee] bg-[#f3f9fd]/90 px-2 sm:gap-3 sm:px-6 backdrop-blur-md">
          <div className="flex items-center gap-2 sm:gap-3 flex-1 max-w-xl min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden min-h-11 min-w-11 shrink-0 rounded-xl border border-border p-2.5 text-foreground hover:bg-secondary/70"
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>

            <form onSubmit={handleQuickSearch} className="relative flex-1 min-w-0 flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="pointer-events-none absolute left-3 top-3 sm:left-3.5 h-4 w-4 text-muted-foreground" />
                <input
                  value={searchQuery}
                  onFocus={() => setShowSearchDropdown(true)}
                  onBlur={() => setTimeout(() => setShowSearchDropdown(false), 180)}
                  onChange={(e) => {
                    setSearchQuery(e.target.value.toUpperCase());
                    setShowSearchDropdown(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setShowSearchDropdown(false);
                  }}
                  placeholder="Search NSE, BSE, MCX (RELIANCE, WIPRO, GOLD...)"
                  className="h-10 w-full rounded-xl border border-border bg-card/70 pl-9 sm:pl-10 pr-3 sm:pr-16 text-base sm:text-xs font-mono uppercase placeholder:font-sans placeholder:normal-case placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-sky-500/40"
                />
                <span className="pointer-events-none absolute right-3 top-2.5 hidden md:inline-flex rounded-md border border-border px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground">
                  ENTER
                </span>
                <button
                  type="submit"
                  aria-label="Analyze ticker"
                  className="sm:hidden absolute right-1.5 top-1/2 -translate-y-1/2 rounded-lg bg-sky-600 px-2.5 py-1 text-[11px] font-bold text-white shadow-sm active:scale-95"
                >
                  Go
                </button>

                {showSearchDropdown && searchQuery.trim().length >= 1 && (
                  <div className="absolute left-0 right-0 top-11 z-40 max-h-72 overflow-y-auto rounded-xl border border-border bg-card/95 backdrop-blur-xl shadow-2xl divide-y divide-border/60">
                    {searchingUniverse && searchSuggestions.length === 0 ? (
                      <div className="px-3.5 py-3 text-xs text-muted-foreground">
                        Searching NSE, BSE &amp; MCX...
                      </div>
                    ) : searchSuggestions.length === 0 ? (
                      <div className="px-3.5 py-3 text-xs text-muted-foreground">
                        Press Enter or Analyze to resolve &quot;{searchQuery.trim().toUpperCase()}&quot; live.
                      </div>
                    ) : (
                      searchSuggestions.map((item) => (
                        <button
                          key={`${item.exchange}:${item.ticker}`}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            navigateToAnalysis(item.ticker, item.exchange);
                          }}
                          className="w-full px-3.5 py-2.5 text-left hover:bg-secondary/70 flex items-center justify-between gap-2 transition-colors"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold font-mono text-foreground">{item.ticker}</p>
                            <p className="text-[11px] text-muted-foreground truncate">
                              {item.name}
                              {item.sector ? ` · ${item.sector}` : ""}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {item.cmp !== null && item.cmp !== undefined && (
                              <span className="text-xs font-mono font-semibold text-foreground">
                                {formatINR(item.cmp)}
                              </span>
                            )}
                            <Badge className="text-[10px] font-mono">{item.exchange}</Badge>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
              <Button type="submit" size="sm" className="hidden sm:inline-flex shrink-0 h-10 px-3.5">
                Analyze
              </Button>
            </form>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden xl:block">
              <MarketCountdowns variant="compact" />
            </div>

            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent("marketmitra:open-ai"))}
              className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-xl border border-[#cbe0ee] bg-[#fafdfe] px-2.5 text-xs font-semibold text-sky-700 hover:bg-[#dceefb]"
              aria-label="Ask MarketMitra AI"
              title="Ask AI"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Ask AI</span>
            </button>
            <button
              type="button"
              onClick={() => void handleQuickSync()}
              disabled={quickSyncing}
              className="hidden sm:block rounded-xl border border-[#cbe0ee] bg-[#fafdfe] p-2 text-slate-600 hover:bg-[#dceefb] disabled:opacity-50"
              aria-label="Sync market data"
              title={quickSyncNotice || "Sync market data"}
            >
              <RefreshCw className={cn("h-4 w-4 text-sky-700", quickSyncing && "animate-spin")} />
            </button>
            <button
              type="button"
              onClick={() => router.push("/watchlist")}
              className="hidden sm:block rounded-xl border border-[#cbe0ee] bg-[#fafdfe] p-2 text-slate-600 hover:bg-[#dceefb]"
              aria-label="Open watchlist and alerts"
              title="Watchlist & alerts"
            >
              <Bell className="h-4 w-4 text-amber-600" />
            </button>
            <Link
              href="/settings"
              aria-label="Open profile settings"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#cbe0ee] bg-[#fafdfe] text-slate-600 hover:bg-[#dceefb]"
            >
              <Settings className="h-4 w-4" />
            </Link>

          </div>
        </header>

        <main className="flex-1 p-3.5 sm:p-6 pb-24 lg:pb-8 max-w-[1600px] w-full mx-auto">
          <div key={pathname}>
            {children}
          </div>
        </main>
        <p className="sr-only" role="status" aria-live="polite">{quickSyncNotice}</p>
        {chatLoaded && (
          <DashboardAIChat
            open={chatOpen}
            initialPrompt={chatPrompt}
            onClose={closeChat}
          />
        )}
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile quick navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-border bg-card/95 backdrop-blur-2xl px-0 pt-0.5 pb-[max(0.45rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_-12px_rgba(14,116,214,0.18)]"
      >
        <div className="grid grid-cols-5 gap-0 max-w-md mx-auto">
          {[
            { href: "/", label: "Pulse", icon: LayoutDashboard },
            { href: "/trade", label: "Live Trade", icon: Activity },
            { href: "/analysis", label: "Analysis", icon: TrendingUp },
            { href: "/portfolio", label: "Portfolio", icon: Briefcase },
            { href: "/advisor", label: "Advisor", icon: Bot },
          ].map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex flex-col items-center justify-center gap-0 min-h-[40px] rounded-lg py-0.5 text-[11px] font-medium transition-colors",
                  active
                    ? "bg-sky-500/15 text-sky-600 dark:text-sky-400 font-semibold"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Icon className="h-4 w-4" />
                <span>{item.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className={cn(
              "flex flex-col items-center justify-center gap-0 min-h-[40px] rounded-lg py-0.5 text-[11px] font-medium transition-colors",
              ["/ipo", "/mutual-funds", "/news", "/scanner", "/watchlist", "/settings", "/admin"].includes(pathname)
                ? "bg-sky-500/15 text-sky-600 dark:text-sky-400 font-semibold"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Menu className="h-4 w-4" />
            <span>More</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
