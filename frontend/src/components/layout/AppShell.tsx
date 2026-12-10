"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
  Activity,
  Bot,
  Bookmark,
  Briefcase,
  ChevronRight,
  Filter,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Newspaper,
  Rocket,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  TrendingUp,
  User,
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

const NAV_ITEMS = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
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
  const {
    theme,
    toggleTheme,
    accessToken,
    refreshToken,
    user,
    logout,
    selectedModel,
    setActiveTicker,
    hasHydrated,
  } = useAppStore();
  const [searchQuery, setSearchQuery] = useState("");
  const [searchSuggestions, setSearchSuggestions] = useState<MarketSearchItem[]>([]);
  const [showSearchDropdown, setShowSearchDropdown] = useState(false);
  const [searchingUniverse, setSearchingUniverse] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sessionVerified, setSessionVerified] = useState(false);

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

  return (
    <div className="min-h-screen bg-background gradient-mesh text-foreground flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-border bg-card/75 backdrop-blur-xl z-30">
        <div className="flex h-16 items-center gap-3 border-b border-border px-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 to-blue-600 text-white shadow-lg shadow-sky-500/25">
            <Activity className="h-5 w-5 stroke-[2.5]" />
          </div>
          <div>
            <p className="text-sm font-bold tracking-tight">MarketMitra AI</p>
            <p className="text-[11px] font-medium text-sky-600 dark:text-sky-400">NSE · BSE Quant Terminal</p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3 overflow-y-auto">
          {navItems.map((item) => {
            const active = pathname === item.href;
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "group flex items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all",
                  active
                    ? "bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30 shadow-sm"
                    : "text-muted-foreground hover:bg-secondary/70 hover:text-foreground"
                )}
              >
                <span className="flex items-center gap-3">
                  <Icon className={cn("h-4 w-4", active ? "text-sky-600 dark:text-sky-400" : "text-muted-foreground group-hover:text-foreground")} />
                  {item.label}
                </span>
                {active && <ChevronRight className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />}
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
              <p
                className="mt-0.5 truncate text-xs font-mono text-sky-700 dark:text-sky-400"
                title={user.email}
              >
                {user.email.includes("@") ? user.email : `Username: ${user.email}`}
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
            className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-10 flex w-72 max-w-[82vw] flex-col bg-card/95 backdrop-blur-xl border-r border-border p-4">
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
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="mt-4 flex-1 space-y-1 overflow-y-auto">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    className={cn(
                      "flex items-center justify-between rounded-xl px-3.5 py-3 text-sm font-medium transition-colors",
                      active
                        ? "bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30"
                        : "text-muted-foreground hover:bg-secondary/70 hover:text-foreground"
                    )}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="h-4 w-4" />
                      {item.label}
                    </span>
                    {active && <ChevronRight className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />}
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
                  <p
                    className="mt-0.5 truncate text-xs font-mono text-sky-700 dark:text-sky-400"
                    title={user.email}
                  >
                    {user.email.includes("@") ? user.email : `Username: ${user.email}`}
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
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 flex h-14 sm:h-16 items-center justify-between gap-2.5 sm:gap-3 border-b border-border bg-background/85 px-3 sm:px-6 backdrop-blur-xl">
          <div className="flex items-center gap-2 sm:gap-3 flex-1 max-w-xl min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden shrink-0 rounded-xl border border-border p-2.5 text-foreground hover:bg-secondary/70"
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
                  className="h-10 w-full rounded-xl border border-border bg-card/70 pl-9 sm:pl-10 pr-3 sm:pr-16 text-base sm:text-sm font-mono uppercase placeholder:font-sans placeholder:normal-case placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-sky-500/40"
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
            <MarketCountdowns variant="header" />

            <div className="hidden md:flex items-center gap-2 rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-700 dark:text-sky-300">
              <span className="h-2 w-2 rounded-full bg-sky-500 dark:bg-sky-400 animate-pulse" />
              NSE · BSE · MCX
            </div>

            <Link
              href="/settings"
              className="flex items-center gap-1.5 rounded-xl border border-border bg-card/80 px-2 sm:px-2.5 py-1.5 text-xs hover:border-sky-500/40 transition-colors max-w-[96px] sm:max-w-[210px]"
              title={`Signed in as ${user.full_name} (${user.email})`}
            >
              <User className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
              <span className="truncate font-semibold text-foreground">
                {user.email.split("@")[0]}
              </span>
            </Link>

            <Button
              variant="outline"
              size="icon"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              title={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
            >
              {theme === "dark" ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
            </Button>
          </div>
        </header>

        <main className="flex-1 p-3.5 sm:p-6 pb-24 lg:pb-8 max-w-[1440px] w-full mx-auto">
          <motion.div
            key={pathname}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22 }}
          >
            {children}
          </motion.div>
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile quick navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-border bg-card/95 backdrop-blur-2xl px-1.5 pt-1.5 pb-[max(0.45rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_-12px_rgba(14,116,214,0.18)]"
      >
        <div className="grid grid-cols-5 gap-1 max-w-md mx-auto">
          {[
            { href: "/", label: "Pulse", icon: LayoutDashboard },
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
                  "flex flex-col items-center justify-center gap-0.5 min-h-[46px] rounded-xl py-1.5 text-[11px] font-medium transition-colors",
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
              "flex flex-col items-center justify-center gap-0.5 min-h-[46px] rounded-xl py-1.5 text-[11px] font-medium transition-colors",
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
