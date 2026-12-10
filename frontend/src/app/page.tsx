"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Bell,
  Bot,
  Briefcase,
  CalendarClock,
  Filter,
  Flame,
  History,
  Landmark,
  Newspaper,
  RefreshCw,
  Rocket,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from "lucide-react";

import { SectorPerformanceChart } from "@/components/charts/StockCharts";
import { MarketCountdowns } from "@/components/layout/MarketCountdowns";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { marketApi } from "@/lib/api";
import type { DashboardData, NewsItem, PortfolioAnalysis } from "@/lib/types";
import {
  allotmentTone,
  applyTone,
  cn,
  formatINR,
  formatSignedPct,
  ratingTone,
} from "@/lib/utils";
import { useAppStore } from "@/store/useAppStore";

export default function DashboardPage() {
  const user = useAppStore((s) => s.user);
  const [data, setData] = useState<DashboardData | null>(null);
  const [portfolio, setPortfolio] = useState<PortfolioAnalysis | null>(null);
  const [newsItems, setNewsItems] = useState<NewsItem[]>([]);
  const [newsDate, setNewsDate] = useState<string | null>(null);
  const [newsFilter, setNewsFilter] = useState<string>("All");
  const [refreshingNews, setRefreshingNews] = useState(false);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function refreshDashboard() {
    const [dash, newsRes, portRes] = await Promise.all([
      marketApi.getDashboard(),
      marketApi.getNews(undefined, newsFilter !== "All" ? newsFilter : undefined),
      marketApi.getPortfolio().catch(() => null),
    ]);
    setData(dash);
    setNewsItems(newsRes.items);
    if (newsRes.date) setNewsDate(newsRes.date);
    if (portRes) setPortfolio(portRes);
  }

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [dash, newsRes, portRes] = await Promise.all([
          marketApi.getDashboard(),
          marketApi.getNews(),
          marketApi.getPortfolio().catch(() => null),
        ]);
        if (!active) return;
        setData(dash);
        setNewsItems(newsRes.items);
        if (newsRes.date) setNewsDate(newsRes.date);
        if (portRes) setPortfolio(portRes);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Failed to load market dashboard");
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  async function handleSyncLive() {
    setSyncing(true);
    setSyncNotice(null);
    try {
      const res = await marketApi.syncMarket(true);
      await refreshDashboard();
      setSyncNotice(
        res.stocks_updated > 0 || res.indices_updated > 0
          ? `Synced ${res.stocks_updated} NSE stocks, ${res.indices_updated} indices, ${res.news_added} new articles.`
          : "Upstream feed unreachable — serving latest persisted snapshot."
      );
    } catch (err) {
      setSyncNotice(err instanceof Error ? err.message : "Sync failed");
    } finally {
      setSyncing(false);
    }
  }

  async function handleSentimentFilter(sentiment: string) {
    setNewsFilter(sentiment);
    try {
      const res = await marketApi.getNews(undefined, sentiment);
      setNewsItems(res.items);
      if (res.date) setNewsDate(res.date);
    } catch {
      // keep existing items on transient error
    }
  }

  async function handleRefreshNews() {
    setRefreshingNews(true);
    try {
      const res = await marketApi.getNews(
        undefined,
        newsFilter !== "All" ? newsFilter : undefined,
        true
      );
      setNewsItems(res.items);
      if (res.date) setNewsDate(res.date);
    } finally {
      setRefreshingNews(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="glass-card h-36 rounded-2xl" />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="glass-card h-40 rounded-2xl" />
          ))}
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="glass-card h-28 rounded-2xl" />
          ))}
        </div>
        <div className="glass-card h-80 rounded-2xl" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <Card className="border-rose-500/30">
        <p className="text-sm text-rose-600 dark:text-rose-400">
          {error || "Unable to connect to MarketMitra AI backend API."}
        </p>
      </Card>
    );
  }

  const totalBreadth = Math.max(data.market_breadth.advances + data.market_breadth.declines, 1);
  const advPct = Math.round((data.market_breadth.advances / totalBreadth) * 100);
  const maxGainerMove = Math.max(
    ...data.top_gainers.slice(0, 10).map((g) => Math.abs(g.day_change_pct)),
    1
  );
  const maxLoserMove = Math.max(
    ...(data.top_losers || []).slice(0, 10).map((l) => Math.abs(l.day_change_pct)),
    1
  );
  const sortedHoldings = [...(portfolio?.holdings || [])].sort(
    (a, b) => (b.day_pnl_pct ?? b.pnl_pct) - (a.day_pnl_pct ?? a.pnl_pct)
  );
  const bestHolding = sortedHoldings[0];
  const worstHolding = sortedHoldings.length > 1 ? sortedHoldings[sortedHoldings.length - 1] : undefined;
  const topPortfolioNews = portfolio?.news_alerts?.[0];
  const rawUserLabel =
    user?.full_name?.trim() || (user?.email ? user.email.split("@")[0].trim() : "");
  const userDisplayName = rawUserLabel
    ? rawUserLabel.charAt(0).toUpperCase() + rawUserLabel.slice(1)
    : "";

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Executive Command Center Hero Card */}
      <Card className="relative overflow-hidden border-sky-500/35 bg-gradient-to-br from-sky-500/15 via-blue-500/10 to-cyan-500/12 p-4 sm:p-6">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/35 bg-sky-500/15 px-3 py-1 text-xs font-bold text-sky-700 dark:text-sky-300">
                <Sparkles className="h-3.5 w-3.5" />
                MarketMitra AI Command Center
              </span>
              {data.market_command_center && (
                <Badge tone={ratingTone(data.market_command_center.current.nature)} className="px-3 py-1">
                  Today: {data.market_command_center.current.nature}
                </Badge>
              )}
              <Badge className="font-mono text-[11px]">
                {data.market_breadth.total_tracked} Tracked Stocks
              </Badge>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground">
              {userDisplayName ? `${userDisplayName}'s Smart Dashboard` : "Smart Dashboard"}
            </h1>
            <p className="text-sm text-muted-foreground max-w-2xl">
              Live NSE/BSE/MCX momentum, today vs yesterday index points, tomorrow&apos;s quantitative
              outlook, top 10 movers, and IPO AI verdicts.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 shrink-0">
            <Button variant="outline" size="sm" onClick={handleSyncLive} disabled={syncing} className="bg-background/80">
              <RefreshCw className={cn("h-4 w-4 text-sky-600 dark:text-sky-400", syncing && "animate-spin")} />
              {syncing ? "Syncing..." : "Sync Live Data"}
            </Button>
            <Link href="/scanner">
              <Button variant="secondary" size="sm" className="w-full sm:w-auto">
                <Filter className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                20 Buy / Sell
              </Button>
            </Link>
            <Link href="/portfolio">
              <Button variant="secondary" size="sm" className="w-full sm:w-auto">
                <Briefcase className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                Portfolio P&amp;L
              </Button>
            </Link>
            <Link href="/ipo">
              <Button variant="secondary" size="sm" className="w-full sm:w-auto">
                <Rocket className="h-4 w-4 text-purple-600 dark:text-purple-400" />
                IPO Tracker
              </Button>
            </Link>
            <Link href="/mutual-funds">
              <Button variant="secondary" size="sm" className="w-full sm:w-auto">
                <Landmark className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                Mutual Funds
              </Button>
            </Link>
            <Link href="/news">
              <Button variant="secondary" size="sm" className="w-full sm:w-auto">
                <Newspaper className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                Market News
              </Button>
            </Link>
            <Link href="/advisor" className="col-span-2 sm:col-span-1">
              <Button size="sm" className="w-full sm:w-auto">
                <Bot className="h-4 w-4" />
                Ask AI Advisor
              </Button>
            </Link>
          </div>
        </div>

        {/* Live Breadth Progress Strip */}
        <div className="mt-4 pt-3.5 border-t border-border/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
          <div className="flex items-center gap-3">
            <span className="font-semibold text-foreground">Market Breadth:</span>
            <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
              {data.market_breadth.advances} Advancing ({advPct}%)
            </span>
            <span className="font-mono font-bold text-rose-600 dark:text-rose-400">
              {data.market_breadth.declines} Declining ({100 - advPct}%)
            </span>
          </div>
          <div className="flex-1 max-w-md h-2.5 rounded-full bg-rose-500/25 overflow-hidden flex">
            <div
              className="h-full bg-emerald-500 transition-all"
              style={{ width: `${advPct}%` }}
            />
          </div>
        </div>
      </Card>

      {syncNotice && (
        <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-2.5 text-xs font-medium text-sky-800 dark:text-sky-300">
          {syncNotice}
        </div>
      )}

      {/* Live Opening & Closing Countdowns for NSE, BSE & MCX */}
      <MarketCountdowns variant="cards" />

      {/* Market Command Center: Today Status, Yesterday Nature, Tomorrow Prediction */}
      {data.market_command_center && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Today's Market Status */}
          <Card className="border-t-4 border-t-sky-500 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <Activity className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                Current Market Status
              </span>
              <Badge tone={ratingTone(data.market_command_center.current.nature)}>
                {data.market_command_center.current.nature}
              </Badge>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-border bg-background/70 p-3">
                <p className="text-[11px] text-muted-foreground">NIFTY 50 Points</p>
                <p
                  className={cn(
                    "mt-0.5 font-mono text-base font-extrabold",
                    data.market_command_center.current.nifty_points >= 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-rose-600 dark:text-rose-400"
                  )}
                >
                  {data.market_command_center.current.nifty_points >= 0 ? "+" : ""}
                  {data.market_command_center.current.nifty_points.toFixed(2)} pts
                </p>
                <p className="text-[11px] font-mono text-muted-foreground">
                  {formatSignedPct(data.market_command_center.current.nifty_pct)}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-background/70 p-3">
                <p className="text-[11px] text-muted-foreground">SENSEX Points</p>
                <p
                  className={cn(
                    "mt-0.5 font-mono text-base font-extrabold",
                    data.market_command_center.current.sensex_points >= 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-rose-600 dark:text-rose-400"
                  )}
                >
                  {data.market_command_center.current.sensex_points >= 0 ? "+" : ""}
                  {data.market_command_center.current.sensex_points.toFixed(2)} pts
                </p>
                <p className="text-[11px] font-mono text-muted-foreground">
                  {formatSignedPct(data.market_command_center.current.sensex_pct)}
                </p>
              </div>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {data.market_command_center.current.summary}
            </p>
          </Card>

          {/* Yesterday's Market Nature */}
          <Card className="border-t-4 border-t-blue-500 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <History className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                Yesterday&apos;s Market Nature
              </span>
              <Badge tone={ratingTone(data.market_command_center.yesterday.nature)}>
                {data.market_command_center.yesterday.nature}
              </Badge>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-border bg-background/70 p-3">
                <p className="text-[11px] text-muted-foreground">NIFTY Prev Close</p>
                <p className="mt-0.5 font-mono text-base font-extrabold text-foreground">
                  {data.market_command_center.yesterday.nifty_prev_close.toLocaleString("en-IN", {
                    minimumFractionDigits: 2,
                  })}
                </p>
                <p
                  className={cn(
                    "text-[11px] font-mono font-semibold",
                    data.market_command_center.yesterday.nifty_points === null
                      ? "text-sky-700 dark:text-sky-400"
                      : data.market_command_center.yesterday.nifty_points >= 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-rose-600 dark:text-rose-400"
                  )}
                >
                  {data.market_command_center.yesterday.nifty_points !== null
                    ? `${data.market_command_center.yesterday.nifty_points >= 0 ? "+" : ""}${data.market_command_center.yesterday.nifty_points.toFixed(2)} pts (${formatSignedPct(data.market_command_center.yesterday.nifty_pct ?? 0)})`
                    : "Prev Session Close"}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-background/70 p-3">
                <p className="text-[11px] text-muted-foreground">SENSEX Prev Close</p>
                <p className="mt-0.5 font-mono text-base font-extrabold text-foreground">
                  {data.market_command_center.yesterday.sensex_prev_close !== undefined
                    ? data.market_command_center.yesterday.sensex_prev_close.toLocaleString("en-IN", {
                        minimumFractionDigits: 2,
                      })
                    : "—"}
                </p>
                <p
                  className={cn(
                    "text-[11px] font-mono font-semibold",
                    data.market_command_center.yesterday.sensex_points === null
                      ? "text-sky-700 dark:text-sky-400"
                      : data.market_command_center.yesterday.sensex_points >= 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-rose-600 dark:text-rose-400"
                  )}
                >
                  {data.market_command_center.yesterday.sensex_points !== null
                    ? `${data.market_command_center.yesterday.sensex_points >= 0 ? "+" : ""}${data.market_command_center.yesterday.sensex_points.toFixed(2)} pts (${formatSignedPct(data.market_command_center.yesterday.sensex_pct ?? 0)})`
                    : "Prev Session Close"}
                </p>
              </div>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {data.market_command_center.yesterday.summary}
            </p>
          </Card>

          {/* Tomorrow's Market Prediction */}
          <Card className="border-t-4 border-t-purple-500 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <CalendarClock className="h-4 w-4 text-purple-600 dark:text-purple-400" />
                Tomorrow&apos;s Market Outlook
              </span>
              <div className="flex items-center gap-1.5">
                <Badge tone={ratingTone(data.market_command_center.tomorrow_outlook.bias)}>
                  {data.market_command_center.tomorrow_outlook.bias}
                </Badge>
                <Badge className="text-[10px] font-mono">
                  {data.market_command_center.tomorrow_outlook.confidence} Conf
                </Badge>
              </div>
            </div>
            <div className="rounded-xl border border-border bg-background/70 p-3 flex items-center justify-between gap-2">
              <div>
                <p className="text-[11px] text-muted-foreground">VIX-Implied NIFTY Range</p>
                <p className="font-mono text-sm font-extrabold text-foreground">
                  {data.market_command_center.tomorrow_outlook.expected_nifty_low.toLocaleString("en-IN")} –{" "}
                  {data.market_command_center.tomorrow_outlook.expected_nifty_high.toLocaleString("en-IN")}
                </p>
              </div>
              <span className="rounded-lg bg-purple-500/15 px-2.5 py-1 font-mono text-xs font-bold text-purple-700 dark:text-purple-300">
                ±{data.market_command_center.tomorrow_outlook.implied_nifty_points.toFixed(0)} pts
              </span>
            </div>
            <ul className="space-y-1.5 text-[11px] text-muted-foreground">
              {data.market_command_center.tomorrow_outlook.drivers.slice(0, 3).map((drv) => (
                <li key={drv} className="line-clamp-2 leading-snug">• {drv}</li>
              ))}
            </ul>
          </Card>
        </div>
      )}

      {/* My Portfolio Live Updates */}
      <Card className="border-t-4 border-t-sky-500 bg-gradient-to-r from-sky-500/8 via-transparent to-blue-500/8 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-400">
              <Briefcase className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-bold text-foreground">
                  My Portfolio Updates
                </h2>
                {portfolio && (
                  <Badge className="font-mono text-[10px]">
                    {portfolio.holdings.length} Holdings
                  </Badge>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground truncate">
                {portfolio?.portfolio_name || "Live P&L, daily movers & holdings news alerts"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <Link href="/portfolio" className="flex-1 sm:flex-initial">
              <Button size="sm" variant="secondary" className="w-full sm:w-auto">
                Open Portfolio <ArrowUpRight className="h-3.5 w-3.5" />
              </Button>
            </Link>
          </div>
        </div>

        {portfolio && portfolio.holdings.length > 0 ? (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
              <div className="rounded-xl border border-border bg-background/70 p-3">
                <p className="text-[11px] text-muted-foreground">Current Value</p>
                <p className="mt-0.5 font-mono text-sm sm:text-lg font-extrabold text-foreground truncate">
                  {formatINR(portfolio.current_value, 0)}
                </p>
                <p className="text-[11px] font-mono text-muted-foreground truncate">
                  Inv: {formatINR(portfolio.total_invested, 0)}
                </p>
              </div>

              <div className="rounded-xl border border-border bg-background/70 p-3">
                <p className="text-[11px] text-muted-foreground">Today&apos;s Gain / Loss</p>
                <p
                  className={cn(
                    "mt-0.5 font-mono text-sm sm:text-lg font-extrabold truncate",
                    portfolio.day_pnl >= 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-rose-600 dark:text-rose-400"
                  )}
                >
                  {portfolio.day_pnl >= 0 ? "+" : ""}
                  {formatINR(portfolio.day_pnl, 0)}
                </p>
                <p
                  className={cn(
                    "text-[11px] font-mono font-semibold",
                    portfolio.day_pnl_pct >= 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-rose-600 dark:text-rose-400"
                  )}
                >
                  {formatSignedPct(portfolio.day_pnl_pct)} today
                </p>
              </div>

              <div className="rounded-xl border border-border bg-background/70 p-3">
                <p className="text-[11px] text-muted-foreground">Total Gain / Loss</p>
                <p
                  className={cn(
                    "mt-0.5 font-mono text-sm sm:text-lg font-extrabold truncate",
                    portfolio.total_pnl >= 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-rose-600 dark:text-rose-400"
                  )}
                >
                  {portfolio.total_pnl >= 0 ? "+" : ""}
                  {formatINR(portfolio.total_pnl, 0)}
                </p>
                <p
                  className={cn(
                    "text-[11px] font-mono font-semibold",
                    portfolio.total_pnl_pct >= 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-rose-600 dark:text-rose-400"
                  )}
                >
                  {formatSignedPct(portfolio.total_pnl_pct)} overall
                </p>
              </div>

              <div className="rounded-xl border border-border bg-background/70 p-3">
                <p className="text-[11px] text-muted-foreground">Health &amp; Risk</p>
                <p className="mt-0.5 font-mono text-sm sm:text-lg font-extrabold text-sky-600 dark:text-sky-400">
                  {portfolio.diversification_score.toFixed(0)}/100 Div
                </p>
                <p className="text-[11px] font-medium text-muted-foreground truncate">
                  {portfolio.sector_allocation.length} sectors · {portfolio.risk_level} Risk
                </p>
              </div>
            </div>

            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 pt-1 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                {bestHolding && (
                  <Link
                    href={`/analysis?ticker=${encodeURIComponent(bestHolding.ticker)}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background/75 px-2.5 py-1.5 hover:border-sky-500/40 transition-colors"
                  >
                    <TrendingUp className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span className="text-muted-foreground">Top Today:</span>
                    <strong className="font-mono">{bestHolding.ticker}</strong>
                    <span
                      className={cn(
                        "font-mono font-bold",
                        (bestHolding.day_pnl_pct ?? bestHolding.pnl_pct) >= 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-rose-600 dark:text-rose-400"
                      )}
                    >
                      {formatSignedPct(bestHolding.day_pnl_pct ?? bestHolding.pnl_pct)}
                    </span>
                  </Link>
                )}
                {worstHolding && (
                  <Link
                    href={`/analysis?ticker=${encodeURIComponent(worstHolding.ticker)}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background/75 px-2.5 py-1.5 hover:border-sky-500/40 transition-colors"
                  >
                    <TrendingDown className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                    <span className="text-muted-foreground">Watch:</span>
                    <strong className="font-mono">{worstHolding.ticker}</strong>
                    <span
                      className={cn(
                        "font-mono font-bold",
                        (worstHolding.day_pnl_pct ?? worstHolding.pnl_pct) >= 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-rose-600 dark:text-rose-400"
                      )}
                    >
                      {formatSignedPct(worstHolding.day_pnl_pct ?? worstHolding.pnl_pct)}
                    </span>
                  </Link>
                )}
              </div>

              {topPortfolioNews && (
                <Link
                  href="/portfolio"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 text-[11px] font-medium text-sky-800 dark:text-sky-300 hover:bg-sky-500/15 transition-colors min-w-0"
                >
                  <Bell className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
                  <span className="truncate">
                    News Alert: {topPortfolioNews.title}
                  </span>
                </Link>
              )}
            </div>
          </>
        ) : (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-dashed border-sky-500/35 bg-background/60 p-3.5 text-xs text-muted-foreground">
            <span>
              Add holdings or import your broker CSV in Portfolio Analyzer to track Today&apos;s P&amp;L, monthly returns, and alerts right here.
            </span>
            <Link href="/portfolio" className="font-semibold text-sky-600 dark:text-sky-400 hover:underline shrink-0">
              Add Holdings →
            </Link>
          </div>
        )}
      </Card>

      {/* Market Indices Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
        {data.indices.map((idx) => {
          const pos = idx.change_pct >= 0;
          return (
            <Card
              key={idx.name}
              className={cn(
                "relative overflow-hidden border-l-4",
                pos ? "border-l-emerald-500" : "border-l-rose-500"
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  {idx.name}
                </span>
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] sm:text-xs font-bold",
                    pos
                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                      : "bg-rose-500/15 text-rose-700 dark:text-rose-400"
                  )}
                >
                  {pos ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                  {formatSignedPct(idx.change_pct)}
                </span>
              </div>
              <p className="mt-2 text-base sm:text-2xl font-extrabold font-mono tracking-tight truncate">
                {idx.value.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
              </p>
              <p
                className={cn(
                  "mt-1 text-[11px] sm:text-xs font-mono font-semibold",
                  pos ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                )}
              >
                {idx.change >= 0 ? "+" : ""}
                {idx.change.toFixed(2)} pts today
              </p>
            </Card>
          );
        })}
      </div>

      {/* Top AI Picks & Visual Sector Momentum Bar Chart */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <Card className="xl:col-span-2">
          <CardHeader>
            <div>
              <CardTitle className="text-base">Top AI-Scored Conviction Picks</CardTitle>
              <p className="text-xs text-muted-foreground">
                Ranked by Fundamental (35%), Growth (25%), Technical (20%), and Safety (20%)
              </p>
            </div>
            <Link
              href="/scanner"
              className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline flex items-center gap-1"
            >
              20 Buy / 20 Sell <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </CardHeader>

          {/* Mobile Card List */}
          <div className="space-y-2.5 md:hidden">
            {data.top_ai_picks.map((s) => (
              <Link
                key={s.ticker}
                href={`/analysis?ticker=${s.ticker}`}
                className="block rounded-xl border border-border/80 bg-background/50 p-3.5 hover:border-sky-500/40 transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-foreground">{s.ticker}</span>
                      <Badge tone={ratingTone(s.ai_rating)}>{s.ai_rating}</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground truncate">
                      {s.name} · {s.sector}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-mono font-bold">{formatINR(s.cmp)}</p>
                    <p
                      className={cn(
                        "font-mono text-xs font-semibold",
                        s.day_change_pct >= 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-rose-600 dark:text-rose-400"
                      )}
                    >
                      {formatSignedPct(s.day_change_pct)}
                    </p>
                  </div>
                </div>
                <div className="mt-2.5 pt-2 border-t border-border/60 flex items-center justify-between text-xs">
                  <span className="font-mono text-muted-foreground">
                    PE {s.pe_ratio.toFixed(1)}x · ROE {s.roe.toFixed(1)}%
                  </span>
                  <span className="font-mono font-bold text-sky-600 dark:text-sky-400">
                    AI {s.ai_score?.toFixed(1)}/100
                  </span>
                </div>
              </Link>
            ))}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="pb-2.5 font-medium">Stock</th>
                  <th className="pb-2.5 font-medium text-right">CMP</th>
                  <th className="pb-2.5 font-medium text-right">1D Chg</th>
                  <th className="pb-2.5 font-medium text-right">PE / ROE</th>
                  <th className="pb-2.5 font-medium text-right">AI Score</th>
                  <th className="pb-2.5 font-medium text-right">Rating</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {data.top_ai_picks.map((s) => (
                  <tr key={s.ticker} className="hover:bg-secondary/35 transition-colors">
                    <td className="py-3">
                      <Link href={`/analysis?ticker=${s.ticker}`} className="group block">
                        <span className="font-bold text-foreground group-hover:text-sky-600 dark:group-hover:text-sky-400">
                          {s.ticker}
                        </span>
                        <span className="block text-xs text-muted-foreground truncate max-w-[190px]">
                          {s.name} · {s.sector}
                        </span>
                      </Link>
                    </td>
                    <td className="py-3 text-right font-mono font-semibold">{formatINR(s.cmp)}</td>
                    <td
                      className={cn(
                        "py-3 text-right font-mono text-xs font-semibold",
                        s.day_change_pct >= 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-rose-600 dark:text-rose-400"
                      )}
                    >
                      {formatSignedPct(s.day_change_pct)}
                    </td>
                    <td className="py-3 text-right font-mono text-xs text-muted-foreground">
                      {s.pe_ratio.toFixed(1)}x / {s.roe.toFixed(1)}%
                    </td>
                    <td className="py-3 text-right font-mono font-bold text-sky-600 dark:text-sky-400">
                      {s.ai_score?.toFixed(1)}/100
                    </td>
                    <td className="py-3 text-right">
                      <Badge tone={ratingTone(s.ai_rating)}>{s.ai_rating}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        {/* Sector Performance Chart + Top Mover */}
        <Card className="flex flex-col justify-between">
          <div>
            <CardHeader className="flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <div>
                  <CardTitle className="text-base">Sector Momentum</CardTitle>
                  <p className="text-[11px] text-muted-foreground">
                    Ranked daily % move · Tap a sector to scan
                  </p>
                </div>
              </div>
              <Badge className="font-mono text-[10px]">
                {data.market_breadth.advances} Adv / {data.market_breadth.declines} Dec
              </Badge>
            </CardHeader>
            <SectorPerformanceChart data={data.sector_heatmap} />
          </div>

          <div className="mt-3 rounded-xl border border-border bg-secondary/40 p-3 flex items-center justify-between text-xs font-semibold">
            <span className="flex items-center gap-1.5">
              <Flame className="h-4 w-4 text-amber-500 dark:text-amber-400" />
              Top Daily Mover
            </span>
            {data.top_gainers[0] && (
              <Link
                href={`/analysis?ticker=${data.top_gainers[0].ticker}`}
                className="text-sky-600 dark:text-sky-400 hover:underline font-mono font-bold"
              >
                {data.top_gainers[0].ticker} ({formatSignedPct(data.top_gainers[0].day_change_pct)})
              </Link>
            )}
          </div>
        </Card>
      </div>

      {/* Top 10 Gainers & Top 10 Losers */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="border-sky-500/25">
          <CardHeader>
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <CardTitle className="text-base">Top 10 Gainers</CardTitle>
            </div>
            <Badge tone="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30">
              Top {Math.min(10, data.top_gainers.length)}
            </Badge>
          </CardHeader>
          <div className="divide-y divide-border/60">
            {data.top_gainers.slice(0, 10).map((s, idx) => {
              const barPct = Math.min(100, Math.round((Math.abs(s.day_change_pct) / maxGainerMove) * 100));
              return (
                <Link
                  key={`gainer:${s.ticker}`}
                  href={`/analysis?ticker=${encodeURIComponent(s.ticker)}`}
                  className="py-3 px-2 flex items-center justify-between gap-2 hover:bg-secondary/35 rounded-lg transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-emerald-500/15 text-[11px] font-mono font-bold text-emerald-700 dark:text-emerald-400">
                      {idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs font-bold text-foreground">{s.ticker}</p>
                        {s.ai_rating && (
                          <Badge tone={ratingTone(s.ai_rating)} className="text-[10px] py-0 px-1.5">
                            {s.ai_rating}
                          </Badge>
                        )}
                      </div>
                      <p className="text-[11px] text-muted-foreground truncate max-w-[165px] sm:max-w-[210px]">
                        {s.name} · {s.sector}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0 w-24">
                    <p className="font-mono text-xs font-semibold">{formatINR(s.cmp)}</p>
                    <p className="font-mono text-xs font-bold text-emerald-600 dark:text-emerald-400">
                      {formatSignedPct(s.day_change_pct)}
                    </p>
                    <div className="mt-0.5 h-1 rounded-full bg-secondary overflow-hidden">
                      <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${barPct}%` }} />
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </Card>

        <Card className="border-rose-500/25">
          <CardHeader>
            <div className="flex items-center gap-2">
              <TrendingDown className="h-4 w-4 text-rose-600 dark:text-rose-400" />
              <CardTitle className="text-base">Top 10 Losers</CardTitle>
            </div>
            <Badge tone="bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30">
              Top {Math.min(10, (data.top_losers || []).length)}
            </Badge>
          </CardHeader>
          <div className="divide-y divide-border/60">
            {(data.top_losers || []).slice(0, 10).map((s, idx) => {
              const barPct = Math.min(100, Math.round((Math.abs(s.day_change_pct) / maxLoserMove) * 100));
              return (
                <Link
                  key={`loser:${s.ticker}`}
                  href={`/analysis?ticker=${encodeURIComponent(s.ticker)}`}
                  className="py-3 px-2 flex items-center justify-between gap-2 hover:bg-secondary/35 rounded-lg transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-rose-500/15 text-[11px] font-mono font-bold text-rose-700 dark:text-rose-400">
                      {idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs font-bold text-foreground">{s.ticker}</p>
                        {s.ai_rating && (
                          <Badge tone={ratingTone(s.ai_rating)} className="text-[10px] py-0 px-1.5">
                            {s.ai_rating}
                          </Badge>
                        )}
                      </div>
                      <p className="text-[11px] text-muted-foreground truncate max-w-[165px] sm:max-w-[210px]">
                        {s.name} · {s.sector}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0 w-24">
                    <p className="font-mono text-xs font-semibold">{formatINR(s.cmp)}</p>
                    <p className="font-mono text-xs font-bold text-rose-600 dark:text-rose-400">
                      {formatSignedPct(s.day_change_pct)}
                    </p>
                    <div className="mt-0.5 h-1 rounded-full bg-secondary overflow-hidden">
                      <div className="h-full bg-rose-500 rounded-full" style={{ width: `${barPct}%` }} />
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </Card>
      </div>

      {/* AI News Engine & IPO Status Highlights */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <Card className="xl:col-span-2">
          <CardHeader className="flex-wrap gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Newspaper className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              <CardTitle className="text-base">
                Today&apos;s AI News Engine (ET · Livemint · CNBC · BusinessLine)
              </CardTitle>
              {newsDate && (
                <Badge tone="border-sky-500/30 bg-sky-500/15 text-sky-700 dark:text-sky-300 text-[10px]">
                  {newsDate}
                </Badge>
              )}
              <Link
                href="/news"
                className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline inline-flex items-center gap-0.5"
              >
                Full News Hub <ArrowUpRight className="h-3 w-3" />
              </Link>
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full">
              {["All", "Bullish", "Neutral", "Bearish"].map((tag) => (
                <button
                  key={tag}
                  onClick={() => handleSentimentFilter(tag)}
                  className={cn(
                    "rounded-lg px-2.5 py-1 text-xs font-medium transition-colors",
                    newsFilter === tag
                      ? "bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950 font-semibold"
                      : "bg-secondary text-muted-foreground hover:text-foreground"
                  )}
                >
                  {tag}
                </button>
              ))}
              <button
                type="button"
                onClick={handleRefreshNews}
                disabled={refreshingNews}
                title="Refresh today's market news"
                aria-label="Refresh today's market news"
                className="rounded-lg border border-border bg-secondary/70 p-1.5 text-muted-foreground hover:text-foreground disabled:opacity-50"
              >
                <RefreshCw className={cn("h-3.5 w-3.5", refreshingNews && "animate-spin")} />
              </button>
            </div>
          </CardHeader>

          <div className="space-y-3">
            {newsItems.slice(0, 5).map((item) => (
              <div
                key={item.id}
                role="link"
                tabIndex={0}
                onClick={() => window.open(item.url, "_blank", "noopener,noreferrer")}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    window.open(item.url, "_blank", "noopener,noreferrer");
                  }
                }}
                className="group cursor-pointer rounded-xl border border-border/80 bg-background/50 p-3.5 hover:border-sky-500/45 hover:bg-secondary/30 transition-all"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span className="font-semibold text-foreground">{item.source}</span>
                    <span>·</span>
                    <span>
                      {new Date(item.published_at).toLocaleString("en-IN", {
                        day: "2-digit",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>
                  <Badge tone={ratingTone(item.sentiment)}>{item.sentiment}</Badge>
                </div>
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="mt-1.5 inline-flex items-center gap-1 text-sm font-semibold group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-colors"
                >
                  <span>{item.title}</span>
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0 opacity-60 group-hover:opacity-100" />
                </a>
                <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                  <span className="font-semibold text-sky-600 dark:text-sky-400">AI Summary: </span>
                  {item.ai_summary}
                </p>
                {item.related_tickers && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {item.related_tickers.split(",").map((t) => (
                      <Link
                        key={t}
                        href={`/analysis?ticker=${t.trim()}`}
                        onClick={(e) => e.stopPropagation()}
                        className="rounded-md border border-border bg-secondary/70 px-2 py-0.5 text-[11px] font-mono font-semibold hover:border-sky-500/50"
                      >
                        {t.trim()}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </Card>

        <Card className="space-y-4">
          <CardHeader className="mb-0">
            <div className="flex items-center gap-2">
              <Rocket className="h-4 w-4 text-purple-600 dark:text-purple-400" />
              <CardTitle className="text-base">IPO Status &amp; AI Verdict</CardTitle>
            </div>
            <Link href="/ipo" className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline">
              Full IPO Tracker →
            </Link>
          </CardHeader>

          {data.ipo_overview && (
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl border border-border bg-background/60 p-2">
                <p className="text-[10px] uppercase text-muted-foreground font-semibold">Open</p>
                <p className="text-sm font-extrabold font-mono text-emerald-600 dark:text-emerald-400">
                  {data.ipo_overview.open_count}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-background/60 p-2">
                <p className="text-[10px] uppercase text-muted-foreground font-semibold">Upcoming</p>
                <p className="text-sm font-extrabold font-mono text-amber-600 dark:text-amber-400">
                  {data.ipo_overview.upcoming_count}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-background/60 p-2">
                <p className="text-[10px] uppercase text-muted-foreground font-semibold">Apply Picks</p>
                <p className="text-sm font-extrabold font-mono text-blue-600 dark:text-blue-400">
                  {data.ipo_overview.apply_count}
                </p>
              </div>
            </div>
          )}

          <div className="space-y-3">
            {data.open_ipos.map((ipo) => {
              const allotment = ipo.allotment_chance || "Medium";
              const applyLabel = ipo.should_apply || "Neutral / Wait";
              const estProfit = ipo.estimated_profit_per_lot ?? ipo.gmp * ipo.lot_size;
              return (
                <Link
                  key={ipo.id}
                  href={`/ipo?symbol=${encodeURIComponent(ipo.symbol)}`}
                  className="block rounded-xl border border-border/80 bg-background/50 p-3.5 space-y-2.5 hover:border-sky-500/45 hover:bg-secondary/35 transition-all"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <Badge className="text-[10px] uppercase font-mono">{ipo.status}</Badge>
                        <span className="text-[11px] font-medium text-muted-foreground truncate">
                          {ipo.ipo_nature || ipo.sector}
                        </span>
                      </div>
                      <p className="mt-1 text-sm font-bold text-foreground truncate">{ipo.company}</p>
                    </div>
                    <Badge tone={applyTone(applyLabel)} className="shrink-0">
                      {applyLabel}
                    </Badge>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <p className="text-[11px] text-muted-foreground">1 Lot Price</p>
                      <p className="font-mono font-bold">
                        {formatINR(ipo.lot_price ?? ipo.min_investment, 0)}
                      </p>
                      <p className="text-[10px] text-muted-foreground">{ipo.lot_size} shares</p>
                    </div>
                    <div>
                      <p className="text-[11px] text-muted-foreground">Est. Profit/Lot</p>
                      <p
                        className={cn(
                          "font-mono font-bold",
                          estProfit >= 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-600 dark:text-rose-400"
                        )}
                      >
                        {estProfit >= 0 ? "+" : ""}
                        {formatINR(estProfit, 0)}
                      </p>
                      <p className="text-[10px] font-mono text-muted-foreground">
                        GMP {ipo.gmp >= 0 ? "+" : ""}
                        {ipo.gmp_pct}%
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-muted-foreground">Sub</p>
                      <p className="font-mono font-bold">{ipo.total_subscription}x</p>
                      <p className="text-[10px] text-muted-foreground">Closes {ipo.close_date}</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-border/60">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={ratingTone(ipo.ipo_rating)} className="text-[10px]">
                        {ipo.ipo_rating}
                      </Badge>
                      <Badge tone={allotmentTone(allotment)} className="text-[10px]">
                        Allotment: {allotment}
                      </Badge>
                    </div>
                    <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 inline-flex items-center gap-0.5">
                      More info <ArrowUpRight className="h-3 w-3" />
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        </Card>
      </div>
    </div>
  );
}
