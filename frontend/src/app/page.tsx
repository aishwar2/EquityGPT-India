"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Bell,
  Bot,
  Briefcase,
  CalendarClock,
  Flame,
  Landmark,
  Newspaper,
  RefreshCw,
  Rocket,
  TrendingDown,
  TrendingUp,
} from "lucide-react";

import { SectorPerformanceChart } from "@/components/charts/StockCharts";
import { HoldingPerformanceMap } from "@/components/portfolio/PortfolioIntelligence";
import { DashboardTradingFunds } from "@/components/portfolio/DashboardTradingFunds";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import {
  syncAccountMutualFunds,
  syncAccountPortfolioHistory,
} from "@/lib/accountPortfolioSync";
import { marketApi } from "@/lib/api";
import { formatSipDate, getNextSipDate } from "@/lib/mutualFundPortfolio";
import { getIstDate } from "@/lib/portfolioRiskMetrics";
import type {
  DashboardData,
  IPOItem,
  NewsItem,
  PortfolioAnalysis,
} from "@/lib/types";
import {
  allotmentTone,
  applyTone,
  cn,
  formatINR,
  formatSignedPct,
  ratingTone,
} from "@/lib/utils";
import { useAppStore } from "@/store/useAppStore";
import { getAllMarketCountdowns, getLastTradingSessionDate } from "@/lib/marketHours";
import {
  calculateMutualFundHolding,
  calculateMutualFundPortfolio,
  getTodayIstDate,
} from "@/utils/mfMath";

function estimatedIpoProfit(ipo: IPOItem): number {
  return ipo.estimated_profit_per_lot ?? ipo.estimated_listing_gain_per_lot ?? ipo.gmp * ipo.lot_size;
}

function decodeHtmlEntities(value: string): string {
  const textarea = document.createElement("textarea");
  textarea.innerHTML = value;
  return textarea.value;
}

function cleanAndDedupeNews(items: NewsItem[]): NewsItem[] {
  const cleaned = items.map((item) => ({
    ...item,
    title: decodeHtmlEntities(item.title),
    raw_summary: decodeHtmlEntities(item.raw_summary),
    ai_summary: decodeHtmlEntities(item.ai_summary),
  }));
  const normalizedTitle = (title: string) =>
    title.toLocaleLowerCase("en").replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
  const tokens = (title: string) => new Set(normalizedTitle(title).split(" ").filter(Boolean));
  const unique: NewsItem[] = [];

  for (const item of cleaned) {
    const itemTokens = tokens(item.title);
    const duplicate = unique.some((existing) => {
      if (existing.source.trim().toLowerCase() !== item.source.trim().toLowerCase()) return false;
      const existingTokens = tokens(existing.title);
      const overlap = [...itemTokens].filter((token) => existingTokens.has(token)).length;
      const union = new Set([...itemTokens, ...existingTokens]).size;
      const smallerTitle = Math.min(itemTokens.size, existingTokens.size);
      return union > 0 && smallerTitle > 0 && (overlap / union >= 0.7 || overlap / smallerTitle >= 0.82);
    });
    if (!duplicate) unique.push(item);
  }
  return unique;
}

function MarketMoversPanel({ data, isMarketOpen }: { data: DashboardData; isMarketOpen: boolean }) {
  const [tab, setTab] = useState<"Gainers" | "Losers">("Gainers");
  const movers = tab === "Gainers" ? data.top_gainers : data.top_losers ?? [];

  return (
    <Card className="space-y-3 p-3 xl:rounded-2xl xl:p-5 xl:shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold xl:text-base">
          {isMarketOpen ? "Today's Market Movers" : "Latest Session Movers"}
        </h2>
        <div className="flex rounded-lg border border-[#cbe0ee] bg-[#f0f7fc] p-0.5">
          {(["Gainers", "Losers"] as const).map((item) => (
            <button key={item} type="button" aria-pressed={tab === item} onClick={() => setTab(item)}
              className={cn("rounded-md px-2 py-1 text-[10px] font-semibold", tab === item ? item === "Gainers" ? "bg-emerald-600 text-white" : "bg-rose-600 text-white" : "text-slate-500")}>
              {item}
            </button>
          ))}
        </div>
      </div>
      <div className="divide-y divide-[#cbe0ee]/70">
        {movers.slice(0, 5).map((stock, index) => (
          <Link key={`${tab}:${stock.ticker}`} href={`/analysis?ticker=${encodeURIComponent(stock.ticker)}`}
            className="flex items-center justify-between gap-2 py-2 hover:bg-[#f0f7fc]">
            <div className="flex min-w-0 items-center gap-2">
              <span className="num-tabular flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#f0f7fc] text-[10px] font-bold text-slate-600">{index + 1}</span>
              <div className="min-w-0">
                <p className="num-tabular truncate text-xs font-bold text-slate-900">{stock.ticker}</p>
                <p className="truncate text-[10px] text-slate-500">{stock.name}</p>
              </div>
            </div>
            <div className="shrink-0 text-right">
              {stock.ai_rating && <Badge tone={ratingTone(stock.ai_rating)} className="mb-0.5 text-[9px]">{stock.ai_rating}</Badge>}
              <p className="num-tabular text-[10px] font-semibold text-slate-700">{formatINR(stock.cmp, 2)}</p>
              <p className={cn("num-tabular text-[10px] font-bold", stock.day_change_pct >= 0 ? "text-emerald-700" : "text-rose-600")}>{formatSignedPct(stock.day_change_pct)}</p>
            </div>
          </Link>
        ))}
        {movers.length === 0 && <p className="py-4 text-center text-xs text-slate-500">Mover data is not available.</p>}
      </div>
    </Card>
  );
}

function MarketSentimentPanel({ data, isMarketOpen }: { data: DashboardData; isMarketOpen: boolean }) {
  const command = data.market_command_center;
  const nature = command?.current.nature ??
    (data.market_breadth.advances === data.market_breadth.declines
      ? "Neutral"
      : data.market_breadth.advances > data.market_breadth.declines
        ? "Bullish"
        : "Bearish");

  return (
    <Card className="space-y-3 p-3 xl:rounded-2xl xl:p-5 xl:shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-bold xl:text-base">
          <Activity className="h-4 w-4 text-sky-600 dark:text-sky-400" />
          Market Sentiment &amp; Outlook
        </h2>
        <Badge tone={ratingTone(nature)}>{nature}</Badge>
      </div>

      {command ? (
        <>
          <div className="rounded-xl border border-border bg-background/60 p-3 xl:p-4">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              {isMarketOpen ? "Current market" : "Latest completed session"}
            </p>
            <div className="mt-1 flex items-center justify-between gap-2">
              <div>
                <p className="text-sm font-bold">{command.current.nature}</p>
                <p className="text-[11px] font-mono text-muted-foreground">
                  NIFTY {command.current.nifty_points >= 0 ? "+" : ""}
                  {command.current.nifty_points.toFixed(2)} pts · {formatSignedPct(command.current.nifty_pct)}
                </p>
              </div>
              <span className={cn("text-xl", command.current.nifty_points >= 0 ? "text-emerald-500" : "text-rose-500")}>
                {command.current.nifty_points >= 0 ? "↗" : "↘"}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 xl:gap-3">
            <div className="rounded-xl border border-border bg-background/50 p-2.5 xl:p-3">
              <p className="text-[10px] text-muted-foreground">Previous session</p>
              <p className="text-xs font-semibold">{command.yesterday.nature}</p>
              <p className="font-mono text-[10px] text-muted-foreground">
                NIFTY {formatINR(command.yesterday.nifty_prev_close, 0)}
              </p>
            </div>
            <div className="rounded-xl border border-border bg-background/50 p-2.5 xl:p-3">
              <p className="text-[10px] text-muted-foreground">
                {isMarketOpen ? "Tomorrow" : "Next session"} · {command.tomorrow_outlook.confidence} confidence
              </p>
              <p className="text-xs font-semibold">{command.tomorrow_outlook.bias}</p>
              <p className="font-mono text-[10px] text-muted-foreground">
                {formatINR(command.tomorrow_outlook.expected_nifty_low, 0)}–{formatINR(command.tomorrow_outlook.expected_nifty_high, 0)}
              </p>
            </div>
          </div>
          {command.tomorrow_outlook.drivers[0] && (
            <p className="line-clamp-2 text-[10px] leading-relaxed text-muted-foreground">
              <CalendarClock className="mr-1 inline h-3 w-3" />
              {command.tomorrow_outlook.drivers[0]}
            </p>
          )}
        </>
      ) : (
        <p className="text-xs text-muted-foreground">
          Breadth is {data.market_breadth.advances} advancing and {data.market_breadth.declines} declining stocks.
        </p>
      )}
    </Card>
  );
}

function PortfolioMarketAlertsPanel({
  portfolio,
  snapshots,
  userId,
  isMarketOpen,
  latestSessionDate,
  latestSessionLabel,
}: {
  portfolio: PortfolioAnalysis | null;
  snapshots: ReturnType<typeof useAppStore.getState>["portfolioHistorySnapshots"];
  userId: number | undefined;
  isMarketOpen: boolean;
  latestSessionDate: string;
  latestSessionLabel: string;
}) {
  const holdings = portfolio?.holdings ?? [];
  const monthKey = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
  }).format(new Date());
  const monthSnapshots = snapshots
    .filter((snapshot) =>
      snapshot.userId === userId &&
      snapshot.date.startsWith(monthKey) &&
      snapshot.date < latestSessionDate
    )
    .sort((a, b) => a.date.localeCompare(b.date));
  const monthStartPrice = new Map<string, number>();
  for (const snapshot of monthSnapshots) {
    for (const holding of snapshot.holdings ?? []) {
      if (holding.cmp > 0 && !monthStartPrice.has(holding.ticker.toUpperCase())) {
        monthStartPrice.set(holding.ticker.toUpperCase(), holding.cmp);
      }
    }
  }
  const dayMovers = holdings.map((holding) => ({
    ticker: holding.ticker,
    changePct: holding.day_pnl_pct ??
      (holding.prev_close && holding.prev_close > 0
        ? ((holding.cmp - holding.prev_close) / holding.prev_close) * 100
        : 0),
  }));
  const monthMovers = holdings.flatMap((holding) => {
    const startPrice = monthStartPrice.get(holding.ticker.toUpperCase());
    if (!startPrice || startPrice <= 0) return [];
    return [{
      ticker: holding.ticker,
      changePct: ((holding.cmp - startPrice) / startPrice) * 100,
    }];
  });

  function HoldingMoverList({
    title,
    items,
    positive,
    emptyMessage,
  }: {
    title: string;
    items: Array<{ ticker: string; changePct: number }>;
    positive: boolean;
    emptyMessage: string;
  }) {
    return (
      <div className="min-h-[130px] rounded-xl border border-slate-200 bg-white p-3 xl:p-4">
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="text-xs font-bold text-slate-700 xl:text-sm">{title}</p>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-600">
            {items.length}
          </span>
        </div>
        {items.length ? (
          <div className="max-h-[100px] space-y-1.5 overflow-y-auto pr-1">
            {items.slice(0, 5).map((item) => (
              <Link
                key={item.ticker}
                href={`/analysis?ticker=${encodeURIComponent(item.ticker)}`}
                className="flex items-center justify-between gap-2 rounded-lg px-1 py-1 hover:bg-slate-50"
              >
                <span className="truncate text-xs font-bold text-slate-800">{item.ticker}</span>
                <span className={cn(
                  "num-tabular shrink-0 text-xs font-bold",
                  positive ? "text-emerald-700" : "text-rose-700"
                )}>
                  {formatSignedPct(item.changePct)}
                </span>
              </Link>
            ))}
          </div>
        ) : (
          <p className="text-xs leading-relaxed text-slate-500">{emptyMessage}</p>
        )}
      </div>
    );
  }

  return (
    <div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4 xl:gap-3">
        <HoldingMoverList
          title={`Your holdings · ${isMarketOpen ? "Today's" : latestSessionLabel} gainers`}
          items={[...dayMovers].filter((item) => item.changePct > 0).sort((a, b) => b.changePct - a.changePct)}
          positive
          emptyMessage={holdings.length ? "No holdings gained in the latest session." : "Add portfolio holdings to track gains."}
        />
        <HoldingMoverList
          title={`Your holdings · ${isMarketOpen ? "Today's" : latestSessionLabel} losers`}
          items={[...dayMovers].filter((item) => item.changePct < 0).sort((a, b) => a.changePct - b.changePct)}
          positive={false}
          emptyMessage={holdings.length ? "No holdings declined in the latest session." : "Add portfolio holdings to track losses."}
        />
        <HoldingMoverList
          title="Your holdings · This month gainers"
          items={[...monthMovers].filter((item) => item.changePct > 0).sort((a, b) => b.changePct - a.changePct)}
          positive
          emptyMessage={monthSnapshots.length ? "No held stocks gained this month." : "Month-to-date needs a saved holdings snapshot."}
        />
        <HoldingMoverList
          title="Your holdings · This month losers"
          items={[...monthMovers].filter((item) => item.changePct < 0).sort((a, b) => a.changePct - b.changePct)}
          positive={false}
          emptyMessage={monthSnapshots.length ? "No held stocks declined this month." : "Month-to-date needs a saved holdings snapshot."}
        />
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const user = useAppStore((s) => s.user);
  const profileImage = useAppStore((s) => s.profileImage);
  const trackedMutualFunds = useAppStore((s) => s.trackedMutualFunds);
  const portfolioHistorySnapshots = useAppStore((s) => s.portfolioHistorySnapshots);
  const recordPortfolioSnapshot = useAppStore((s) => s.recordPortfolioSnapshot);
  const [data, setData] = useState<DashboardData | null>(null);
  const [portfolio, setPortfolio] = useState<PortfolioAnalysis | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [newsItems, setNewsItems] = useState<NewsItem[]>([]);
  const [newsDate, setNewsDate] = useState<string | null>(null);
  const [newsFilter, setNewsFilter] = useState<string>("All");
  const [sectorViewMode, setSectorViewMode] = useState<"easy" | "graph">("easy");
  const [refreshingNews, setRefreshingNews] = useState(false);
  const [loading, setLoading] = useState(true);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function updatePortfolio(res: PortfolioAnalysis) {
    setPortfolio(res);
    if (user?.id && res.current_value > 0) {
      const snapshot = {
        userId: user.id,
        date: getIstDate(),
        currentValue: res.current_value,
        investedAmount: res.total_invested,
        holdings: res.holdings.map((holding) => ({
          ticker: holding.ticker,
          cmp: holding.cmp,
          currentValue: holding.current_value,
          quantity: holding.quantity,
        })),
      };
      recordPortfolioSnapshot(snapshot);
      void syncAccountPortfolioHistory(user.id, snapshot).catch((err) => {
        setSyncNotice(
          err instanceof Error
            ? `Portfolio history sync failed: ${err.message}`
            : "Portfolio history sync failed."
        );
      });
    }
  }

  async function refreshDashboard(isActive: () => boolean = () => true) {
    const [dash, newsRes, portRes] = await Promise.all([
      marketApi.getDashboard(),
      marketApi.getNews(undefined, newsFilter !== "All" ? newsFilter : undefined),
      marketApi.getPortfolio().catch(() => null),
    ]);
    if (!isActive()) return;
    setData(dash);
    setNewsItems(cleanAndDedupeNews(newsRes.items));
    if (newsRes.date) setNewsDate(newsRes.date);
    if (portRes) updatePortfolio(portRes);
  }

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    const handleRefreshEvent = () => {
      void refreshDashboard().catch((err) => {
        setSyncNotice(err instanceof Error ? `Dashboard refresh failed: ${err.message}` : "Dashboard refresh failed.");
      });
    };
    window.addEventListener("marketmitra:refresh-dashboard", handleRefreshEvent);
    if (user?.id) {
      void syncAccountMutualFunds(user.id).catch((err) => {
        if (active) {
          setSyncNotice(
            err instanceof Error
              ? `Mutual-fund sync failed: ${err.message}`
              : "Mutual-fund sync failed."
          );
        }
      });
    }
    async function load() {
      try {
        await refreshDashboard(() => active);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Failed to load market dashboard");
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
      window.removeEventListener("marketmitra:refresh-dashboard", handleRefreshEvent);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSentimentFilter(sentiment: string) {
    setNewsFilter(sentiment);
    try {
      const res = await marketApi.getNews(undefined, sentiment);
      setNewsItems(cleanAndDedupeNews(res.items));
      if (res.date) setNewsDate(res.date);
    } catch (err) {
      setSyncNotice(err instanceof Error ? `News filter failed: ${err.message}` : "News filter failed.");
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
      setNewsItems(cleanAndDedupeNews(res.items));
      if (res.date) setNewsDate(res.date);
    } finally {
      setRefreshingNews(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-3 animate-pulse">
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
  const topProfitIpos = [...data.open_ipos].sort(
    (a, b) => estimatedIpoProfit(b) - estimatedIpoProfit(a)
  );
  const sortedHoldings = [...(portfolio?.holdings || [])].sort(
    (a, b) => (b.day_pnl_pct ?? b.pnl_pct) - (a.day_pnl_pct ?? a.pnl_pct)
  );
  const bestHolding = sortedHoldings[0];
  const worstHolding = sortedHoldings.length > 1 ? sortedHoldings[sortedHoldings.length - 1] : undefined;
  const topPortfolioNews = portfolio?.news_alerts?.[0];
  const todayIstDate = getTodayIstDate();
  const trackedFundsWithValuations = trackedMutualFunds.map((fund) => ({
    fund,
    valuation: calculateMutualFundHolding(
      fund.investments ?? [],
      fund.latest_nav,
      fund.latest_nav_date ?? "",
      todayIstDate
    ),
  }));
  const trackedFundsPortfolio = calculateMutualFundPortfolio(
    trackedMutualFunds.map((fund) => ({
      transactions: fund.investments ?? [],
      latest_nav: fund.latest_nav,
      latest_nav_date: fund.latest_nav_date ?? "",
      today: todayIstDate,
    }))
  );
  const trackedFundsValue = trackedFundsPortfolio.current_value;
  const trackedFundsInvested = trackedFundsPortfolio.invested;
  const trackedFundsPnl = trackedFundsPortfolio.unrealized_pnl;
  const nextScheduledSip = trackedMutualFunds
    .map((fund) => ({
      fund,
      date: fund.sip_day ? getNextSipDate(fund.sip_day) : null,
    }))
    .filter((entry): entry is { fund: (typeof trackedMutualFunds)[number]; date: string } => Boolean(entry.date))
    .sort((a, b) => a.date.localeCompare(b.date))[0];
  const rawUserLabel =
    user?.full_name?.trim() || "Investor";
  const userDisplayName = rawUserLabel
    ? rawUserLabel.charAt(0).toUpperCase() + rawUserLabel.slice(1)
    : "";
  const nseSession = getAllMarketCountdowns(now).find((market) => market.market === "NSE");
  const isMarketOpen = nseSession?.status === "OPEN";
  const latestSessionDate = getLastTradingSessionDate(now);
  const latestSessionLabel = new Intl.DateTimeFormat("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${latestSessionDate}T00:00:00Z`));
  const marketNature = data.market_command_center?.current.nature ??
    (advPct > 50 ? "Bullish" : advPct < 50 ? "Bearish" : "Neutral");
  const niftyPct = data.market_command_center?.current.nifty_pct;
  const marketLine = !isMarketOpen
    ? `Markets are closed. Showing ${latestSessionLabel}'s closing data; live session prices will update when trading resumes.`
    : marketNature === "Bullish"
      ? `${niftyPct === undefined ? "Positive breadth" : `NIFTY 50 is ${niftyPct >= 0 ? "up" : "down"} ${formatSignedPct(niftyPct)}`} with ${data.market_breadth.advances} advancing stocks.`
      : marketNature === "Bearish"
        ? `Broad selling pressure with ${data.market_breadth.declines} stocks declining.`
        : "Indices are trading range-bound with balanced market breadth.";

  return (
    <div className="space-y-2 xl:space-y-5">
      <div className="no-scrollbar flex overflow-x-auto rounded-xl border border-[#e2e8f0] bg-white">
        {data.indices.slice(0, 5).map((index) => (
          <div key={index.name} className="flex min-w-[210px] flex-1 items-center justify-between gap-2 border-r border-[#e2e8f0] bg-white px-3 py-2 text-xs last:border-r-0">
            <span className="font-bold text-slate-700">{index.name}</span>
            <span className="num-tabular text-slate-900">{index.value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}</span>
            <span className={cn("num-tabular font-bold", index.change >= 0 ? "text-emerald-600" : "text-rose-600")}>
              {index.change >= 0 ? "+" : ""}{index.change.toFixed(2)} ({formatSignedPct(index.change_pct)})
            </span>
          </div>
        ))}
      </div>

      <Card className="flex min-h-[80px] items-center justify-between gap-3 p-3 shadow-sm xl:rounded-2xl xl:p-3">
        <div className="flex min-w-0 items-center gap-3">
          {profileImage ? (
            <Image
              src={profileImage}
              alt={`${userDisplayName}'s profile`}
              width={64}
              height={64}
              unoptimized
              className="h-14 w-14 shrink-0 rounded-full object-cover ring-2 ring-blue-100"
            />
          ) : (
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-blue-600 text-lg font-extrabold text-white ring-2 ring-blue-100">
              {userDisplayName.slice(0, 1).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-base font-extrabold tracking-tight text-slate-900 xl:text-xl">
                {(() => {
                  const hour = Number(new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", hourCycle: "h23" }).format(now));
                  return `${hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening"}${userDisplayName ? `, ${userDisplayName}` : ""}`;
                })()}
              </h1>
              <span className={cn(
                "rounded-full border px-2 py-1 text-[10px] font-bold",
                isMarketOpen
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-slate-200 bg-slate-100 text-slate-700"
              )}>
                {isMarketOpen ? `${marketNature} Market` : "Market Closed"}
              </span>
              <span className="text-[11px] text-slate-500">
                {isMarketOpen
                  ? `${new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric" }).format(now)} · IST`
                  : `Latest close · ${latestSessionLabel}`}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              {isMarketOpen ? "Market is" : "Latest session was"}{" "}
              <span className={cn("font-bold", marketNature === "Bullish" ? "text-emerald-700" : marketNature === "Bearish" ? "text-rose-700" : "text-slate-700")}>
                {marketNature.toLowerCase()}
              </span>{" "}
              — {marketLine}
            </p>
          </div>
        </div>
        <div className="hidden shrink-0 items-center gap-2 xl:flex">
          <div className="flex h-8 w-36 items-center gap-1.5" title={`${data.market_breadth.advances} advancing, ${data.market_breadth.declines} declining`}>
            <span className="text-[10px] font-bold text-emerald-700">{data.market_breadth.advances} Up</span>
            <div className="flex h-1.5 flex-1 overflow-hidden rounded-full bg-rose-100">
              <div className="h-full bg-emerald-500" style={{ width: `${advPct}%` }} />
            </div>
            <span className="text-[10px] font-bold text-rose-600">{data.market_breadth.declines} Down</span>
          </div>
          <Button size="sm" onClick={() => window.dispatchEvent(new CustomEvent("marketmitra:open-ai"))}><Bot className="h-4 w-4" /> AI Brief</Button>
          <Link href="/portfolio"><Button variant="outline" size="sm">Portfolio</Button></Link>
          <Link href="/watchlist"><Button variant="outline" size="sm"><Bell className="h-4 w-4" /> Alerts On</Button></Link>
        </div>
      </Card>

      {syncNotice && (
        <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-2.5 text-xs font-medium text-sky-800 dark:text-sky-300">
          {syncNotice}
        </div>
      )}

      <PortfolioMarketAlertsPanel
        portfolio={portfolio}
        snapshots={portfolioHistorySnapshots}
        userId={user?.id}
        isMarketOpen={isMarketOpen}
        latestSessionDate={latestSessionDate}
        latestSessionLabel={latestSessionLabel}
      />

      {/* Main institutional bento grid */}
      <div className="grid grid-cols-1 gap-2 xl:grid-cols-12 xl:gap-5">
      <div className="space-y-2 xl:col-span-8 xl:row-span-3 xl:space-y-5">
      <Card className="space-y-3 p-3 shadow-sm xl:space-y-5 xl:rounded-3xl xl:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-400">
              <Briefcase className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-bold text-foreground">
                  My Portfolio Overview
                </h2>
                {portfolio && (
                  <Badge className="font-mono text-[10px]">
                    {portfolio.holdings.length} Holdings
                  </Badge>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground truncate">
                {portfolio?.portfolio_name || "Core India Equity"}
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
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
              <div className="col-span-1 rounded-2xl border border-blue-200/80 bg-gradient-to-br from-blue-50/90 via-white to-indigo-50/60 p-3.5 sm:p-4">
                <p className="text-[11px] font-semibold text-blue-700">Current Value</p>
                <p className="mt-1 truncate font-mono text-xl font-extrabold tracking-tight text-slate-900 xl:text-2xl">{formatINR(portfolio.current_value, 0)}</p>
                <p className={cn("mt-1 inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold", portfolio.total_pnl >= 0 ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700")}>
                  {portfolio.total_pnl >= 0 ? "+" : ""}{formatINR(portfolio.total_pnl, 0)} ({formatSignedPct(portfolio.total_pnl_pct)})
                </p>
              </div>

              <DashboardTradingFunds />

              <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
                <p className="text-[11px] text-slate-500">Total Invested</p>
                <p className="mt-1 truncate font-mono text-xl font-extrabold tracking-tight text-slate-900 xl:text-2xl">{formatINR(portfolio.total_invested, 0)}</p>
                <p className="mt-1 text-[11px] text-slate-500">Cost basis from your portfolio holdings</p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
                <p className="text-[11px] text-muted-foreground">
                  {isMarketOpen ? "Today's Gain / Loss" : `${latestSessionLabel} Gain / Loss`}
                </p>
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
                  {formatSignedPct(portfolio.day_pnl_pct)} {isMarketOpen ? "today" : "latest session"}
                </p>
              </div>

            </div>
            <p className="text-[10px] text-slate-500">
              Diversification {portfolio.diversification_score.toFixed(0)}/100 · Risk {portfolio.risk_score}/100 ({portfolio.risk_level}) · Net return {formatSignedPct(portfolio.total_pnl_pct)}
            </p>

            <HoldingPerformanceMap
              holdings={portfolio.holdings}
              snapshots={portfolioHistorySnapshots}
              userId={user?.id ?? null}
              todayPnl={portfolio.day_pnl}
              onSelectTicker={(ticker) => window.dispatchEvent(new CustomEvent<string>(
                "marketmitra:open-ai",
                { detail: `Run a quant audit for ${ticker}: review valuation, momentum, portfolio fit, and key risks.` }
              ))}
            />

            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 pt-1 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                {bestHolding && (
                  <Link
                    href={`/analysis?ticker=${encodeURIComponent(bestHolding.ticker)}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background/75 px-2.5 py-1.5 hover:border-sky-500/40 transition-colors"
                  >
                    <TrendingUp className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span className="text-muted-foreground">{isMarketOpen ? "Top Today:" : "Top Session:"}</span>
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
          <>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-dashed border-sky-500/35 bg-background/60 p-3.5 text-xs text-muted-foreground">
              <span>
                Add holdings or import your broker CSV in Portfolio Analyzer to track Today&apos;s P&amp;L, monthly returns, and alerts right here.
              </span>
              <Link href="/portfolio" className="font-semibold text-sky-600 dark:text-sky-400 hover:underline shrink-0">
                Add Holdings →
              </Link>
            </div>
            <DashboardTradingFunds />
          </>
        )}
      </Card>
      </div>
      <aside className="space-y-2 xl:col-span-4 xl:space-y-4">
        <MarketSentimentPanel data={data} isMarketOpen={isMarketOpen} />
        <MarketMoversPanel data={data} isMarketOpen={isMarketOpen} />
        <Link href="/trade" className="flex items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50/60 p-3 text-xs font-bold text-blue-800 hover:bg-blue-50">
          <span>Open Live Trade</span><ArrowUpRight className="h-4 w-4" />
        </Link>
        <Card className="space-y-3 p-3 xl:rounded-2xl xl:p-5 xl:shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold xl:text-base">Sector &amp; Concentration Guardrail</h2>
            <span className="num-tabular rounded-md border border-[#cbe0ee] bg-[#f0f7fc] px-2 py-0.5 text-[10px] font-bold text-sky-800">25% CAP</span>
          </div>
          <p className="text-[10px] text-slate-500">Portfolio allocation against a 25% single-sector risk limit.</p>
          {portfolio?.sector_allocation.length ? portfolio.sector_allocation.slice(0, 4).map((sector) => (
            <div key={sector.sector}>
              <div className="flex justify-between gap-2 text-[11px]">
                <span className="truncate font-medium text-slate-700">{sector.sector}</span>
                <span className={cn("num-tabular font-bold", sector.weight_pct > 25 ? "text-rose-600" : "text-slate-800")}>{sector.weight_pct.toFixed(1)}%</span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-[#e1eff8]">
                <div className={cn("h-full rounded-full", sector.weight_pct > 25 ? "bg-rose-500" : "bg-gradient-to-r from-[#0284c7] to-[#2563eb]")}
                  style={{ width: `${Math.min(100, sector.weight_pct / 25 * 100)}%` }} />
              </div>
            </div>
          )) : <p className="rounded-lg border border-dashed border-[#cbe0ee] px-3 py-4 text-center text-xs text-slate-500">Add holdings to view sector concentration.</p>}
        </Card>
        <details id="alertsWidget" className="rounded-2xl border border-slate-200 bg-white px-3 py-2.5 text-xs shadow-sm">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-bold text-slate-800">
            <span>Corporate Actions &amp; Price Alerts (0 Active)</span>
            <Link href="/watchlist" className="rounded-lg border border-blue-200 bg-blue-50 px-2 py-1 text-[10px] font-bold text-blue-700">Add Alert ▾</Link>
          </summary>
          <p className="mt-2 text-slate-500">No active corporate-action or price-alert feed is configured.</p>
        </details>
      </aside>

      {/* Mutual Fund Portfolio Snapshot */}
      <Card className="border-t-4 border-t-indigo-500 space-y-1.5 p-3 xl:col-span-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400">
              <Landmark className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-bold">Mutual fund portfolio</h2>
              <p className="text-xs text-muted-foreground">
                {trackedMutualFunds.length
                  ? `${trackedMutualFunds.length} tracked ${trackedMutualFunds.length === 1 ? "fund" : "funds"}`
                  : "Track your long-term investments alongside your stocks"}
              </p>
            </div>
          </div>
          <Link href="/mutual-funds">
            <Button size="sm" variant="secondary">
              <Landmark className="h-3.5 w-3.5" />
              {trackedMutualFunds.length ? "Manage funds" : "Add mutual funds"}
            </Button>
          </Link>
        </div>
        {trackedMutualFunds.length ? (
          <>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 xl:grid-cols-2">
              <div className="rounded-xl border border-border bg-background/70 p-2">
                <p className="text-xs text-muted-foreground">Current value</p>
                <p className="mt-1 truncate font-mono text-base font-extrabold">{formatINR(trackedFundsValue, 0)}</p>
              </div>
              <div className="rounded-xl border border-border bg-background/70 p-2">
                <p className="text-xs text-muted-foreground">Invested</p>
                <p className="mt-1 truncate font-mono text-base font-extrabold">{formatINR(trackedFundsInvested, 0)}</p>
              </div>
              <div className="col-span-2 rounded-xl border border-border bg-background/70 p-2 sm:col-span-1 xl:col-span-2">
                <p className="text-xs text-muted-foreground">Unrealized P&amp;L</p>
                <p className={cn("mt-1 truncate font-mono text-base font-extrabold", trackedFundsPnl >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")}>
                  {trackedFundsPnl >= 0 ? "+" : ""}{formatINR(trackedFundsPnl, 0)}
                  <span className="ml-1 text-xs font-semibold">
                    ({trackedFundsPortfolio.return_pct === null ? "—" : formatSignedPct(trackedFundsPortfolio.return_pct)})
                  </span>
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Portfolio XIRR {trackedFundsPortfolio.xirr === null ? "—" : formatSignedPct(trackedFundsPortfolio.xirr * 100)}
                </p>
              </div>
            </div>
            {nextScheduledSip && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-500/25 bg-indigo-500/5 px-2.5 py-1.5">
                <span className="text-xs text-muted-foreground">
                  Next SIP · <strong className="text-foreground">{nextScheduledSip.fund.scheme_name}</strong>
                </span>
                <span className="font-mono text-xs font-bold text-indigo-700 dark:text-indigo-300">
                  {formatSipDate(nextScheduledSip.date)} · {formatINR(nextScheduledSip.fund.sip_monthly_amount ?? 0, 0)}
                </span>
              </div>
            )}
            <div className="divide-y divide-border/60">
              {trackedFundsWithValuations.slice(0, 2).map(({ fund, valuation }) => {
                const latestInvestment = [...(fund.investments ?? [])]
                  .filter((investment) => investment.date <= todayIstDate)
                  .sort((a, b) => a.date.localeCompare(b.date))
                  .at(-1)?.date;
                const nextSipDate = fund.sip_day ? getNextSipDate(fund.sip_day) : null;
                const pendingFirstSip = valuation.status === "UPCOMING_SIP" && fund.units <= 0;
                const missingHistory = valuation.status === "UPCOMING_SIP" && fund.units > 0;
                return (
                  <div key={fund.scheme_code} className="flex flex-col gap-1 py-1.5 sm:flex-row sm:items-center sm:justify-between xl:flex-col xl:items-start">
                    <div className="w-full min-w-0 sm:flex-1 xl:w-full">
                      <p className="truncate text-sm font-semibold">{fund.scheme_name}</p>
                      <p className="num-tabular text-xs text-muted-foreground">
                        {latestInvestment
                          ? `Last invested ${new Date(`${latestInvestment}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}`
                          : "Investment date not recorded"}
                      </p>
                      {fund.sip_monthly_amount && nextSipDate && (
                        <p className="text-xs font-medium text-indigo-700 dark:text-indigo-300">
                          Next SIP {formatSipDate(nextSipDate)} · {formatINR(fund.sip_monthly_amount, 0)}/mo
                        </p>
                      )}
                    </div>
                    {pendingFirstSip
                      ? <Badge className="max-w-full whitespace-normal border border-amber-200 bg-amber-50 text-left text-[10px] leading-tight text-amber-700 sm:max-w-[58%] xl:max-w-full">Pending First SIP / NAV Sync</Badge>
                      : missingHistory
                        ? <Badge className="max-w-full whitespace-normal border border-amber-200 bg-amber-50 text-left text-[10px] leading-tight text-amber-700 sm:max-w-[58%] xl:max-w-full">Transaction history needed</Badge>
                        : <p className="num-tabular text-sm font-bold sm:shrink-0">{formatINR(valuation.current_value, 0)}</p>}
                  </div>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground">
              NAV values refresh in the Mutual Funds Explorer; use Refresh Live NAVs there to update all tracked schemes.
            </p>
          </>
        ) : (
          <p className="rounded-xl border border-dashed border-indigo-500/30 bg-background/50 px-3 py-3 text-sm text-muted-foreground">
            Add an investment amount to any fund and track units, current value and returns here.
          </p>
        )}
      </Card>
      </div>

      {/* Top AI Picks & Visual Sector Momentum Bar Chart */}
      <div className="grid grid-cols-1 gap-2 xl:grid-cols-12 xl:gap-5">
        <Card className="p-3 shadow-sm xl:col-span-8 xl:rounded-3xl xl:p-6">
          <CardHeader className="mb-2">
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
          <div className="space-y-1.5 md:hidden">
            {data.top_ai_picks.slice(0, 5).map((s) => (
              <Link
                key={s.ticker}
                href={`/analysis?ticker=${s.ticker}`}
                className="block rounded-xl border border-border/80 bg-background/50 p-3 hover:border-sky-500/40 transition-colors"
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
                {data.top_ai_picks.slice(0, 5).map((s) => (
                  <tr key={s.ticker} className="hover:bg-secondary/35 transition-colors">
                    <td className="py-2.5">
                      <Link href={`/analysis?ticker=${s.ticker}`} className="group block">
                        <span className="font-bold text-foreground group-hover:text-sky-600 dark:group-hover:text-sky-400">
                          {s.ticker}
                        </span>
                        <span className="block text-xs text-muted-foreground truncate max-w-[190px]">
                          {s.name} · {s.sector}
                        </span>
                      </Link>
                    </td>
                    <td className="py-2.5 text-right font-mono font-semibold">{formatINR(s.cmp)}</td>
                    <td
                      className={cn(
                        "py-2.5 text-right font-mono text-xs font-semibold",
                        s.day_change_pct >= 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-rose-600 dark:text-rose-400"
                      )}
                    >
                      {formatSignedPct(s.day_change_pct)}
                    </td>
                    <td className="py-2.5 text-right font-mono text-xs text-muted-foreground">
                      {s.pe_ratio.toFixed(1)}x / {s.roe.toFixed(1)}%
                    </td>
                    <td className="py-2.5 text-right font-mono font-bold text-sky-600 dark:text-sky-400">
                      {s.ai_score?.toFixed(1)}/100
                    </td>
                    <td className="py-2.5 text-right">
                      <Badge tone={ratingTone(s.ai_rating)}>{s.ai_rating}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        {/* Sector Performance Chart + Top Mover */}
        <Card className="flex flex-col justify-between p-3 shadow-sm xl:col-span-4 xl:rounded-3xl xl:p-6">
          <div>
            <CardHeader className="mb-2 flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <div>
                  <CardTitle className="text-base">Sector Momentum</CardTitle>
                  <p className="text-[11px] text-muted-foreground">
                    Ranked daily % move · Tap a sector to scan
                  </p>
                </div>
              </div>
              <div className="flex rounded-lg border border-[#cbe0ee] bg-[#f0f7fc] p-0.5">
                {(["easy", "graph"] as const).map((mode) => (
                  <button key={mode} type="button" aria-pressed={sectorViewMode === mode} onClick={() => setSectorViewMode(mode)}
                    className={cn("rounded-md px-2 py-1 text-[9px] font-semibold capitalize", sectorViewMode === mode ? "bg-white text-sky-700 shadow-sm" : "text-slate-500")}>
                    {mode === "easy" ? "Easy View" : "Graph"}
                  </button>
                ))}
              </div>
            </CardHeader>
            {sectorViewMode === "graph" ? (
              <SectorPerformanceChart data={data.sector_heatmap} />
            ) : (
              <div className="space-y-1.5">
                {data.sector_heatmap.slice(0, 6).map((sector) => (
                  <div key={sector.sector} className="flex items-center justify-between gap-2 rounded-lg border border-[#cbe0ee] bg-[#f0f7fc] px-2.5 py-2">
                    <span className="truncate text-[11px] font-medium text-slate-700">{sector.sector}</span>
                    <span className={cn("num-tabular shrink-0 text-[11px] font-bold", sector.avg_change_pct >= 0 ? "text-emerald-700" : "text-rose-600")}>{formatSignedPct(sector.avg_change_pct)}</span>
                  </div>
                ))}
                {!data.sector_heatmap.length && <p className="text-xs text-slate-500">Sector momentum is unavailable.</p>}
              </div>
            )}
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

      {/* AI News Engine & IPO Status Highlights */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12 lg:gap-5">
        <Card className="order-2 lg:order-1 lg:col-span-7">
          <CardHeader className="flex-wrap gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Newspaper className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              <CardTitle className="text-base">
                Today&apos;s AI News Engine (ET · Livemint · CNBC · BusinessLine)
              </CardTitle>
              {newsDate && (
                <Badge tone="border-sky-500/30 bg-sky-500/15 text-sky-700 dark:text-sky-300 text-[10px] num-tabular">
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
                    <span className="num-tabular">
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
                <p className="mt-1 line-clamp-2 text-xs text-muted-foreground leading-relaxed">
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

        <Card className="order-1 space-y-4 lg:order-2 lg:col-span-5">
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
            {topProfitIpos.slice(0, 4).map((ipo) => {
              const allotment = ipo.allotment_chance || "Medium";
              const applyLabel = ipo.should_apply || "Neutral / Wait";
              const estProfit = estimatedIpoProfit(ipo);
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
                      <p className="num-tabular text-[10px] text-muted-foreground">Closes {ipo.close_date}</p>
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
