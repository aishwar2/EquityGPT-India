"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Activity,
  ArrowUpRight,
  BookmarkPlus,
  CheckCircle2,
  Landmark,
  Newspaper,
  Radio,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import {
  FactorRadarChart,
  FinancialsBarChart,
} from "@/components/charts/StockCharts";
import { ChartPanel } from "@/components/charts/ChartPanel";
import type { ChartTimeframe } from "@/components/charts/ChartToolbar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { marketApi } from "@/lib/api";
import type {
  IntradayChartData,
  MarketSearchItem,
  MutualFundDetail,
  MutualFundSearchItem,
  StockAnalysisData,
} from "@/lib/types";
import { cn, formatCrores, formatINR, formatSignedPct, ratingTone } from "@/lib/utils";
import { useAppStore } from "@/store/useAppStore";

type ExchangeOption = "AUTO" | "NSE" | "BSE" | "MCX";
type AnalysisMode = "stocks" | "mutual_funds";

const QUICK_INSTRUMENTS: Array<{ symbol: string; exchange: ExchangeOption; label: string }> = [
  { symbol: "RELIANCE", exchange: "NSE", label: "RELIANCE" },
  { symbol: "TCS", exchange: "NSE", label: "TCS" },
  { symbol: "HDFCBANK", exchange: "NSE", label: "HDFCBANK" },
  { symbol: "WIPRO", exchange: "NSE", label: "WIPRO" },
  { symbol: "SUZLON", exchange: "NSE", label: "SUZLON" },
  { symbol: "MCX", exchange: "NSE", label: "MCX (Stock)" },
  { symbol: "BSE", exchange: "NSE", label: "BSE (Stock)" },
  { symbol: "RELIANCE", exchange: "BSE", label: "RELIANCE.BO" },
  { symbol: "GOLD", exchange: "MCX", label: "MCX GOLD" },
  { symbol: "SILVER", exchange: "MCX", label: "MCX SILVER" },
  { symbol: "CRUDEOIL", exchange: "MCX", label: "MCX CRUDE" },
];

function StockAnalysisContent() {
  const searchParams = useSearchParams();
  const { activeTicker, setActiveTicker } = useAppStore();
  const urlTicker = searchParams.get("ticker")?.toUpperCase();
  const urlExchange = (searchParams.get("exchange")?.toUpperCase() || "AUTO") as ExchangeOption;
  const [tickerInput, setTickerInput] = useState(urlTicker || activeTicker || "RELIANCE");
  const [exchange, setExchange] = useState<ExchangeOption>(
    ["AUTO", "NSE", "BSE", "MCX"].includes(urlExchange) ? urlExchange : "AUTO"
  );
  const [suggestions, setSuggestions] = useState<MarketSearchItem[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [analysis, setAnalysis] = useState<StockAnalysisData | null>(null);
  const [intraday1m, setIntraday1m] = useState<IntradayChartData | null>(null);
  const [intraday1d, setIntraday1d] = useState<IntradayChartData | null>(null);
  const [intradayLoading, setIntradayLoading] = useState(false);
  const [chartTimeframe, setChartTimeframe] = useState<ChartTimeframe>("1m");
  const [autoLive, setAutoLive] = useState(true);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [watchMessage, setWatchMessage] = useState<string | null>(null);
  const [analysisMode, setAnalysisMode] = useState<AnalysisMode>("stocks");
  const [fundQuery, setFundQuery] = useState("");
  const [fundSuggestions, setFundSuggestions] = useState<MutualFundSearchItem[]>([]);
  const [fundDetail, setFundDetail] = useState<MutualFundDetail | null>(null);
  const [fundLoading, setFundLoading] = useState(false);
  const [fundSearching, setFundSearching] = useState(false);
  const [fundError, setFundError] = useState<string | null>(null);

  const fetchIntraday = useCallback(
    async (sym: string, targetExch: ExchangeOption, tf: "1m" | "1D") => {
      setIntradayLoading(true);
      try {
        const res = await marketApi.getStockIntraday(sym, targetExch, tf);
        if (tf === "1m") {
          setIntraday1m(res);
        } else {
          setIntraday1d(res);
        }
      } catch {
        // Keep existing snapshot if intraday feed is temporarily unavailable
      } finally {
        setIntradayLoading(false);
      }
    },
    []
  );

  async function loadTicker(
    sym: string,
    targetExchange: ExchangeOption = exchange,
    forceRefresh = false
  ) {
    const clean = sym.trim().toUpperCase();
    if (!clean) return;
    if (forceRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
      setIntraday1m(null);
      setIntraday1d(null);
    }

    setShowSuggestions(false);
    setError(null);
    setWatchMessage(null);
    try {
      const data = await marketApi.analyzeStock(clean, targetExchange, forceRefresh);
      setAnalysis(data);
      setActiveTicker(data.stock.ticker);
      setTickerInput(data.stock.ticker);

      const resolvedExch = (
        ["NSE", "BSE", "MCX"].includes(data.stock.exchange.toUpperCase())
          ? data.stock.exchange.toUpperCase()
          : targetExchange
      ) as ExchangeOption;

      // Load both 1-min and 1-day intraday charts immediately
      Promise.all([
        fetchIntraday(data.stock.ticker, resolvedExch, "1m"),
        fetchIntraday(data.stock.ticker, resolvedExch, "1D"),
      ]).catch(() => undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not analyze ${clean}`);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  async function loadMutualFund(schemeCode: number) {
    setFundLoading(true);
    setFundError(null);
    setFundDetail(null);
    setFundSuggestions([]);
    try {
      setFundDetail(await marketApi.getMutualFundDetail(schemeCode));
    } catch (err) {
      setFundError(err instanceof Error ? err.message : "Could not load mutual fund analysis.");
    } finally {
      setFundLoading(false);
    }
  }

  useEffect(() => {
    loadTicker(urlTicker || activeTicker || "RELIANCE", exchange, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlTicker]);

  useEffect(() => {
    const query = fundQuery.trim();
    if (analysisMode !== "mutual_funds" || query.length < 2) {
      setFundSuggestions([]);
      setFundSearching(false);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      setFundSearching(true);
      marketApi
        .searchMutualFunds(query, 10)
        .then((res) => {
          if (active) setFundSuggestions(res.items);
        })
        .catch((err) => {
          if (active) setFundError(err instanceof Error ? err.message : "Fund search failed.");
        })
        .finally(() => {
          if (active) setFundSearching(false);
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [analysisMode, fundQuery]);

  // Live 15-second price & intraday chart polling
  useEffect(() => {
    if (analysisMode !== "stocks" || !autoLive || !analysis?.stock?.ticker) return;
    const stockExch = (
      ["NSE", "BSE", "MCX"].includes(analysis.stock.exchange.toUpperCase())
        ? analysis.stock.exchange.toUpperCase()
        : "AUTO"
    ) as ExchangeOption;
    if (chartTimeframe === "1D" || chartTimeframe === "1W" || chartTimeframe === "1M") return;
    const activeIntradayTf: "1m" | "1D" = chartTimeframe === "1m" ? "1m" : "1D";
    const intervalId = setInterval(() => {
      fetchIntraday(analysis.stock.ticker, stockExch, activeIntradayTf);
    }, 15000);
    return () => clearInterval(intervalId);
  }, [analysisMode, autoLive, analysis?.stock?.ticker, analysis?.stock?.exchange, chartTimeframe, fetchIntraday]);

  useEffect(() => {
    const q = tickerInput.trim();
    if (!showSuggestions || q.length < 2) {
      setSuggestions([]);
      return;
    }
    const timer = setTimeout(() => {
      const searchExch = exchange === "AUTO" ? "ALL" : exchange;
      marketApi
        .searchUniverse(q, searchExch)
        .then((res) => setSuggestions(res.items))
        .catch(() => setSuggestions([]));
    }, 220);
    return () => clearTimeout(timer);
  }, [tickerInput, exchange, showSuggestions]);

  async function handleSaveWatchlist() {
    if (!analysis) return;
    const liveCmp = intraday1m?.cmp ?? intraday1d?.cmp ?? analysis.stock.cmp;
    try {
      await marketApi.addToWatchlist(
        analysis.stock.ticker,
        Math.round(liveCmp * 1.12),
        `AI Score ${analysis.recommendation.final_score}/100 (${analysis.recommendation.rating})`
      );
      setWatchMessage(`${analysis.stock.ticker} saved to Watchlist!`);
    } catch (err) {
      setWatchMessage(err instanceof Error ? err.message : "Failed to save");
    }
  }

  const stock = analysis?.stock;
  const rec = analysis?.recommendation;
  const usesIntraday = chartTimeframe === "1m" || chartTimeframe === "5m" || chartTimeframe === "15m" || chartTimeframe === "30m" || chartTimeframe === "1H";
  const activeIntraday = usesIntraday ? (chartTimeframe === "1m" ? intraday1m : intraday1d) : null;
  const liveMarketSnapshot = intraday1m ?? intraday1d;
  const liveCmp = liveMarketSnapshot?.cmp ?? stock?.cmp ?? 0;
  const livePrevClose = liveMarketSnapshot?.prev_close ?? stock?.prev_close ?? 0;
  const liveDayChange =
    liveMarketSnapshot?.day_change ?? Number((liveCmp - livePrevClose).toFixed(2));
  const liveDayChangePct = liveMarketSnapshot?.day_change_pct ?? stock?.day_change_pct ?? 0;
  const fundChartData = fundDetail?.nav_history.slice(-260) ?? [];
  const fundReturns: Array<{ label: string; value: number | null }> = fundDetail
    ? [
        { label: "1M", value: fundDetail.return_1m },
        { label: "3M", value: fundDetail.return_3m },
        { label: "6M", value: fundDetail.return_6m },
        { label: "1Y", value: fundDetail.return_1y },
        { label: "3Y", value: fundDetail.return_3y },
        { label: "5Y", value: fundDetail.return_5y },
      ]
    : [];
  const rangeSpan = Math.max((stock?.high_52w ?? 1) - (stock?.low_52w ?? 0), 0.01);
  const range52wPos = stock
    ? Math.min(100, Math.max(0, ((liveCmp - stock.low_52w) / rangeSpan) * 100))
    : 50;

  return (
    <div className="space-y-6">
      {/* Header & Universal NSE/BSE/MCX Ticker Search */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-sky-500/30 bg-sky-500/10 px-3 py-1 text-xs font-semibold text-sky-700 dark:text-sky-300">
            <Sparkles className="h-3.5 w-3.5" />
            {analysisMode === "stocks"
              ? "Real-Time Prices · Quant Fundamentals · AI Verdict"
              : "Live NAV History · Returns · Fund Risk Analysis"}
          </div>
          <h1 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight">
            {analysisMode === "stocks" ? "Stock & Commodity Analysis Cockpit" : "Mutual Fund Analysis"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {analysisMode === "stocks"
              ? "Live NSE, BSE, and MCX resolution with real-time price ticks, intraday graphs, DMA trends, and AI scoring."
              : "Search Indian mutual funds for NAV history, trailing returns, volatility, drawdown, and risk details."}
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            loadTicker(tickerInput, exchange, false);
          }}
          className={cn(
            "flex flex-wrap sm:flex-nowrap items-center gap-2 w-full lg:w-auto",
            analysisMode !== "stocks" && "hidden"
          )}
        >
          <select
            aria-label="Select exchange"
            value={exchange}
            onChange={(e) => setExchange(e.target.value as ExchangeOption)}
            className="h-11 sm:h-10 rounded-xl border border-border bg-background/70 px-3 text-base sm:text-sm font-semibold"
          >
            <option value="AUTO">All (NSE/BSE/MCX)</option>
            <option value="NSE">NSE</option>
            <option value="BSE">BSE</option>
            <option value="MCX">MCX</option>
          </select>

          <div className="relative flex-1 min-w-[180px] lg:w-72">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input
              value={tickerInput}
              onFocus={() => setShowSuggestions(true)}
              onBlur={() => setTimeout(() => setShowSuggestions(false), 180)}
              onChange={(e) => {
                setTickerInput(e.target.value.toUpperCase());
                setShowSuggestions(true);
              }}
              placeholder="Any NSE/BSE/MCX symbol or name..."
              className="pl-9 font-mono uppercase"
            />
            {showSuggestions && suggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-12 z-40 max-h-72 overflow-y-auto rounded-xl border border-border bg-card/95 backdrop-blur-xl shadow-2xl divide-y divide-border/60">
                {suggestions.map((item) => {
                  const targetExch: ExchangeOption =
                    item.exchange === "BSE" || item.exchange === "MCX" || item.exchange === "NSE"
                      ? item.exchange
                      : "AUTO";
                  return (
                    <button
                      key={`${item.exchange}:${item.ticker}`}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setExchange(targetExch);
                        loadTicker(item.ticker, targetExch, false);
                      }}
                      className="w-full px-3.5 py-2.5 text-left hover:bg-secondary/70 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold font-mono text-foreground">{item.ticker}</p>
                        <p className="text-[11px] text-muted-foreground truncate">{item.name}</p>
                      </div>
                      <Badge className="shrink-0 text-[10px] font-mono">{item.exchange}</Badge>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <Button type="submit" className="w-full sm:w-auto">
            Analyze
          </Button>
        </form>
      </div>

      <div className="inline-flex rounded-xl border border-border bg-card/70 p-1">
        {([
          ["stocks", "Stocks & Commodities"],
          ["mutual_funds", "Mutual Funds"],
        ] as const).map(([mode, label]) => (
          <button
            key={mode}
            type="button"
            onClick={() => setAnalysisMode(mode)}
            className={cn(
              "rounded-lg px-3 py-2 text-xs font-semibold transition-colors",
              analysisMode === mode
                ? "bg-sky-500/15 text-sky-700 dark:text-sky-300 shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {mode === "mutual_funds" && <Landmark className="mr-1.5 inline h-3.5 w-3.5" />}
            {label}
          </button>
        ))}
      </div>

      {analysisMode === "mutual_funds" && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (fundSuggestions[0]) {
              loadMutualFund(fundSuggestions[0].scheme_code);
            } else {
              setFundError("Search for a fund and select a result to open its analysis.");
            }
          }}
          className="flex flex-col sm:flex-row gap-2"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input
              value={fundQuery}
              onChange={(event) => {
                setFundError(null);
                setFundQuery(event.target.value);
              }}
              placeholder="Search mutual funds by scheme name or fund house..."
              className="pl-9"
              aria-label="Search mutual funds"
            />
            {fundSuggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-12 z-40 max-h-72 overflow-y-auto rounded-xl border border-border bg-card/95 shadow-2xl divide-y divide-border/60">
                {fundSuggestions.map((fund) => (
                  <button
                    key={fund.scheme_code}
                    type="button"
                    onMouseDown={(event) => {
                      event.preventDefault();
                      loadMutualFund(fund.scheme_code);
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs hover:bg-secondary/70"
                  >
                    <span className="font-semibold">{fund.scheme_name}</span>
                    <span className="ml-2 font-mono text-[10px] text-muted-foreground">
                      AMFI {fund.scheme_code}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <Button type="submit" disabled={fundSearching || fundLoading}>
            {fundSearching ? "Searching..." : "Analyze Fund"}
          </Button>
        </form>
      )}

      {analysisMode === "mutual_funds" && (
        <div className="space-y-5">
          {fundLoading && <div className="glass-card h-72 rounded-2xl animate-pulse" />}
          {fundError && !fundLoading && (
            <Card className="border-rose-500/30">
              <p role="alert" className="text-sm text-rose-500">{fundError}</p>
            </Card>
          )}
          {fundDetail && !fundLoading && (
            <>
              <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
                <Card className="xl:col-span-2 space-y-4 border-t-4 border-t-indigo-500">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge className="font-mono text-[10px]">AMFI #{fundDetail.scheme_code}</Badge>
                        <Badge>{fundDetail.risk_level} Risk</Badge>
                        <Badge className="text-[10px]">{fundDetail.scheme_type}</Badge>
                      </div>
                      <h2 className="text-lg font-extrabold">{fundDetail.scheme_name}</h2>
                      <p className="text-xs text-muted-foreground">
                        {fundDetail.fund_house} · {fundDetail.category} · NAV as of {fundDetail.latest_date}
                      </p>
                    </div>
                    <Link href="/mutual-funds">
                      <Button type="button" size="sm" variant="secondary">
                        <Landmark className="h-3.5 w-3.5" />
                        Fund Explorer
                      </Button>
                    </Link>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[
                      { label: "Latest NAV", value: formatINR(fundDetail.latest_nav, 2) },
                      { label: "Day Change", value: formatSignedPct(fundDetail.day_change_pct) },
                      { label: "Expense Ratio", value: fundDetail.expense_ratio == null ? "—" : `${fundDetail.expense_ratio.toFixed(2)}%` },
                      { label: "Volatility", value: `${fundDetail.volatility_pct.toFixed(1)}%` },
                    ].map((metric) => (
                      <div key={metric.label} className="rounded-xl border border-border bg-background/60 p-3">
                        <p className="text-[10px] text-muted-foreground">{metric.label}</p>
                        <p className="mt-1 truncate font-mono text-sm font-bold">{metric.value}</p>
                      </div>
                    ))}
                  </div>
                </Card>
                <Card className="space-y-3">
                  <div>
                    <h3 className="text-sm font-bold">Risk &amp; Drawdown</h3>
                    <p className="text-[11px] text-muted-foreground">Historical measures, not a forecast</p>
                  </div>
                  <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3">
                    <p className="text-[11px] text-muted-foreground">Maximum drawdown</p>
                    <p className="mt-1 font-mono text-xl font-extrabold text-amber-700 dark:text-amber-300">
                      {fundDetail.max_drawdown_pct.toFixed(2)}%
                    </p>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {fundDetail.risk_level} risk · {fundDetail.source} data. Review the scheme mandate and portfolio before investing.
                  </p>
                </Card>
              </div>

              <Card className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold">NAV History</h3>
                    <p className="text-[11px] text-muted-foreground">Most recent {fundChartData.length} available NAV observations</p>
                  </div>
                </div>
                <div className="h-64 w-full rounded-xl border border-border bg-background/50 p-2">
                  {fundChartData.length > 1 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={fundChartData}>
                        <defs>
                          <linearGradient id="analysisFundNav" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#6366f1" stopOpacity={0.3} />
                            <stop offset="95%" stopColor="#6366f1" stopOpacity={0.02} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" opacity={0.5} />
                        <XAxis dataKey="date" tickFormatter={(value: string) => value.slice(0, 7)} minTickGap={30} />
                        <YAxis domain={["auto", "auto"]} tickFormatter={(value: number) => value.toFixed(0)} width={50} />
                        <Tooltip
                          formatter={(value: number) => [formatINR(value, 2), "NAV"]}
                          labelFormatter={(value: string) => `Date: ${value}`}
                          contentStyle={{
                            backgroundColor: "hsl(var(--card))",
                            borderColor: "hsl(var(--border))",
                            borderRadius: "0.75rem",
                            fontSize: "11px",
                          }}
                        />
                        <Area type="monotone" dataKey="nav" stroke="#6366f1" strokeWidth={2} fill="url(#analysisFundNav)" />
                      </AreaChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                      NAV history is not available for this scheme.
                    </div>
                  )}
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {fundReturns.map(({ label, value }) => {
                    return (
                      <div key={label} className="rounded-lg border border-border bg-secondary/40 p-2.5">
                        <p className="text-[10px] font-semibold text-muted-foreground">{label}</p>
                        <p className={cn("mt-1 font-mono text-sm font-bold", (value ?? 0) >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")}>
                          {value == null ? "—" : `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </Card>
            </>
          )}
          {!fundDetail && !fundLoading && !fundError && (
            <Card className="border-dashed text-center">
              <Landmark className="mx-auto h-8 w-8 text-indigo-500" />
              <p className="mt-2 text-sm font-semibold">Search a mutual fund to start its analysis</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Compare NAV performance, risk, drawdown, expense ratio, and historical returns.
              </p>
            </Card>
          )}
        </div>
      )}

      {analysisMode === "stocks" && (
        <>
      {/* Quick Ticker Pills across NSE, BSE, and MCX */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 sm:flex-wrap">
        <span className="shrink-0 text-xs font-medium text-muted-foreground">NSE · BSE · MCX:</span>
        {QUICK_INSTRUMENTS.map((item) => {
          const isActive =
            stock?.ticker === item.symbol && stock?.exchange?.toUpperCase() === item.exchange;
          return (
            <button
              key={`${item.exchange}:${item.symbol}`}
              onClick={() => {
                setExchange(item.exchange);
                loadTicker(item.symbol, item.exchange, false);
              }}
              className={cn(
                "shrink-0 rounded-lg border px-3 py-1.5 sm:py-1 text-xs font-mono font-semibold transition-all",
                isActive
                  ? "border-sky-500/40 bg-sky-500/15 text-sky-700 dark:text-sky-300"
                  : "border-border bg-card hover:bg-secondary"
              )}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {loading && <div className="glass-card h-96 rounded-2xl animate-pulse" />}

      {error && !loading && (
        <Card className="border-rose-500/30">
          <p className="text-sm text-rose-500">{error}</p>
        </Card>
      )}

      {analysis && stock && rec && !loading && (
        <>
          {/* Top Summary & Live Price Hero + AI Recommendation Banner */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
            <Card className="xl:col-span-2 flex flex-col justify-between border-t-4 border-t-sky-500 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight">{stock.name}</h2>
                    <Badge className="font-mono bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30">
                      {stock.exchange}: {stock.ticker}
                    </Badge>
                    <button
                      type="button"
                      onClick={() => setAutoLive((v) => !v)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-mono font-bold transition-colors",
                        autoLive
                          ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                          : "border-border bg-secondary text-muted-foreground"
                      )}
                      title="Toggle 15-second live price auto-polling"
                    >
                      <Radio className={cn("h-3 w-3", autoLive && "animate-pulse")} />
                      {autoLive ? "LIVE 15s" : "LIVE PAUSED"}
                    </button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {stock.sector} · {stock.industry} · {stock.market_cap_category}
                  </p>
                  <p className="text-sm text-muted-foreground max-w-2xl leading-relaxed">
                    {stock.description}
                  </p>
                </div>

                <div className="text-left sm:text-right shrink-0 space-y-2">
                  <div>
                    <p className="text-3xl sm:text-4xl font-extrabold font-mono tracking-tight tabular-nums">
                      {formatINR(liveCmp)}
                    </p>
                    <p
                      className={cn(
                        "mt-0.5 inline-flex items-center gap-1.5 text-sm font-mono font-bold",
                        liveDayChangePct >= 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-rose-600 dark:text-rose-400"
                      )}
                    >
                      {liveDayChangePct >= 0 ? (
                        <TrendingUp className="h-4 w-4" />
                      ) : (
                        <TrendingDown className="h-4 w-4" />
                      )}
                      {liveDayChange >= 0 ? "+" : ""}
                      {formatINR(liveDayChange)} ({formatSignedPct(liveDayChangePct)})
                    </p>
                    <p className="text-[11px] font-mono text-muted-foreground">
                      {activeIntraday?.updated_at_ist
                        ? `Live Tick: ${activeIntraday.updated_at_ist}`
                        : "Snapshot Quote"}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2 sm:justify-end">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={refreshing}
                      onClick={() =>
                        loadTicker(
                          stock.ticker,
                          (["NSE", "BSE", "MCX"].includes(stock.exchange.toUpperCase())
                            ? stock.exchange.toUpperCase()
                            : "AUTO") as ExchangeOption,
                          true
                        )
                      }
                    >
                      <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />
                      {refreshing ? "Refreshing..." : "Live Refresh"}
                    </Button>
                    <Button variant="secondary" size="sm" onClick={handleSaveWatchlist}>
                      <BookmarkPlus className="h-4 w-4" />
                      Watchlist
                    </Button>
                  </div>
                  {watchMessage && (
                    <p className="text-xs font-medium text-sky-600 dark:text-sky-400">{watchMessage}</p>
                  )}
                </div>
              </div>

              {/* Intraday OHLC + 52-Week Range Slider Strip */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 rounded-xl border border-border bg-secondary/35 p-3.5">
                <div className="grid grid-cols-4 gap-2 text-xs">
                  <div>
                    <p className="text-[10px] text-muted-foreground uppercase">Prev Close</p>
                    <p className="font-mono font-bold">{formatINR(livePrevClose)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-muted-foreground uppercase">Day Open</p>
                    <p className="font-mono font-bold">
                      {formatINR(activeIntraday?.day_open ?? livePrevClose)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-muted-foreground uppercase">Day High</p>
                    <p className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                      {formatINR(activeIntraday?.day_high ?? liveCmp)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-muted-foreground uppercase">Day Low</p>
                    <p className="font-mono font-bold text-rose-600 dark:text-rose-400">
                      {formatINR(activeIntraday?.day_low ?? liveCmp)}
                    </p>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-mono">
                    <span className="text-muted-foreground">52W Low: {formatINR(stock.low_52w)}</span>
                    <span className="font-semibold text-sky-600 dark:text-sky-400">
                      52W Range ({range52wPos.toFixed(0)}%)
                    </span>
                    <span className="text-muted-foreground">High: {formatINR(stock.high_52w)}</span>
                  </div>
                  <div className="relative h-2 rounded-full bg-secondary overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-rose-500 via-amber-400 to-emerald-500"
                      style={{ width: `${range52wPos}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* Fundamental / Commodity Metrics Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
                {(stock.exchange === "MCX"
                  ? [
                      { label: "Spot/Bench (INR)", value: formatINR(liveCmp) },
                      { label: "Prev Close", value: formatINR(livePrevClose) },
                      { label: "52W High", value: formatINR(stock.high_52w) },
                      { label: "52W Low", value: formatINR(stock.low_52w) },
                      { label: "50-DMA", value: formatINR(stock.dma_50) },
                      { label: "200-DMA", value: formatINR(stock.dma_200) },
                      { label: "RSI (14)", value: `${stock.rsi_14.toFixed(1)}` },
                      { label: "Volume Ratio", value: `${stock.volume_ratio.toFixed(2)}x` },
                      { label: "Exchange", value: "MCX" },
                      { label: "Instrument", value: stock.market_cap_category },
                    ]
                  : [
                      { label: "Live CMP", value: formatINR(liveCmp) },
                      { label: "Market Cap", value: formatCrores(stock.market_cap_cr) },
                      { label: "PE Ratio", value: `${stock.pe_ratio.toFixed(1)}x` },
                      { label: "EPS (TTM)", value: formatINR(stock.eps) },
                      { label: "ROE", value: `${stock.roe.toFixed(1)}%` },
                      { label: "ROCE", value: `${stock.roce.toFixed(1)}%` },
                      { label: "Debt / Equity", value: `${stock.debt_to_equity.toFixed(2)}x` },
                      { label: "Promoter", value: `${stock.promoter_holding.toFixed(1)}%` },
                      { label: "FII Holding", value: `${stock.fii_holding.toFixed(1)}%` },
                      { label: "DII Holding", value: `${stock.dii_holding.toFixed(1)}%` },
                      { label: "Rev Growth", value: `${stock.revenue_growth_yoy.toFixed(1)}%` },
                      { label: "Profit Growth", value: `${stock.profit_growth_yoy.toFixed(1)}%` },
                    ]
                ).map((m) => (
                  <div
                    key={m.label}
                    className="rounded-xl border border-border/80 bg-background/55 p-3 hover:border-sky-500/35 transition-colors"
                  >
                    <p className="text-[11px] font-medium text-muted-foreground">{m.label}</p>
                    <p className="mt-1 text-sm font-bold font-mono">{m.value}</p>
                  </div>
                ))}
              </div>
            </Card>

            {/* AI Score Card */}
            <Card className="border-sky-500/25 border-t-4 border-t-indigo-500 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    MarketMitra AI Verdict
                  </span>
                  <Badge tone={ratingTone(rec.rating)} className="text-xs px-3 py-1 font-bold">
                    {rec.signal} · {rec.rating}
                  </Badge>
                </div>

                <div className="mt-4 flex items-end gap-3">
                  <span className="text-5xl font-extrabold font-mono text-sky-600 dark:text-sky-400">
                    {rec.final_score.toFixed(0)}
                  </span>
                  <span className="pb-1.5 text-sm text-muted-foreground">/ 100 Composite Score</span>
                </div>

                <div className="mt-4 space-y-2.5">
                  {[
                    { label: "Fundamental Score", val: rec.fundamental_score, color: "bg-sky-500" },
                    { label: "Growth Score", val: rec.growth_score, color: "bg-blue-500" },
                    { label: "Technical Score", val: rec.technical_score, color: "bg-purple-500" },
                    { label: "Risk Score (Lower = Safer)", val: rec.risk_score, color: "bg-amber-500" },
                  ].map((item) => (
                    <div key={item.label}>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-muted-foreground">{item.label}</span>
                        <span className="font-mono font-semibold">{item.val.toFixed(1)}</span>
                      </div>
                      <div className="h-2 rounded-full bg-secondary overflow-hidden">
                        <div
                          className={cn("h-full rounded-full", item.color)}
                          style={{ width: `${Math.min(100, item.val)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-5 rounded-xl border border-border bg-secondary/40 p-3">
                <p className="text-xs font-semibold flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                  Why AI recommends {rec.rating}:
                </p>
                <ul className="mt-2 space-y-1.5">
                  {rec.reasons.map((r, i) => (
                    <li key={i} className="flex items-start gap-2 text-xs text-muted-foreground">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400 mt-0.5" />
                      <span>{r}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </Card>
          </div>

          {/* Interactive Charts Row: Live 1m / 1D Intraday + Multi-Month + Radar */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card className="lg:col-span-2">
              <CardHeader className="flex-wrap gap-2">
                <div>
                  <CardTitle className="text-base flex items-center gap-2">
                    <Activity className="h-4 w-4 text-emerald-500" />
                    Live Price Action · Multi-interval OHLCV
                  </CardTitle>
                  <p className="text-xs text-muted-foreground">
                    50-DMA: {formatINR(stock.dma_50)} · 200-DMA: {formatINR(stock.dma_200)} · RSI-14:{" "}
                    {stock.rsi_14} ·{" "}
                    {liveCmp >= stock.dma_50 && stock.dma_50 >= stock.dma_200
                      ? "Bullish Golden Trend"
                      : liveCmp < stock.dma_50
                        ? "Below 50-DMA"
                        : "Consolidation"}
                  </p>
                </div>
                <Badge className="font-mono text-[10px]">
                  {chartTimeframe === "1m"
                    ? "1-Minute"
                    : chartTimeframe === "5m" || chartTimeframe === "15m" || chartTimeframe === "30m" || chartTimeframe === "1H"
                      ? `Aggregated ${chartTimeframe}`
                      : `${chartTimeframe} Historical`}
                </Badge>
              </CardHeader>
              <ChartPanel
                history={analysis.price_history}
                intraday1m={intraday1m?.points}
                intraday5m={intraday1d?.points}
                intradayLoading={intradayLoading}
                ticker={stock.ticker}
                exchange={stock.exchange}
                livePrice={liveCmp}
                activeTimeframe={chartTimeframe}
                liveTickEnabled={autoLive}
                onLiveTickChange={setAutoLive}
                onTimeframeChange={(tf) => {
                  setChartTimeframe(tf);
                  if ((tf === "1m" && !intraday1m) ||
                    ((tf === "5m" || tf === "15m" || tf === "30m" || tf === "1H") && !intraday1d)) {
                    const exch = (
                      ["NSE", "BSE", "MCX"].includes(stock.exchange.toUpperCase())
                        ? stock.exchange.toUpperCase()
                        : "AUTO"
                    ) as ExchangeOption;
                    fetchIntraday(stock.ticker, exch, tf === "1m" ? "1m" : "1D");
                  }
                }}
                prevClose={livePrevClose}
              />
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">AI Multi-Factor Radar</CardTitle>
              </CardHeader>
              <FactorRadarChart score={rec} />
              <div className="mt-2 grid grid-cols-3 gap-2 text-xs text-center">
                <div className="rounded-xl bg-secondary/50 p-2.5">
                  <p className="text-muted-foreground">Beta</p>
                  <p className="font-mono font-bold">{stock.beta.toFixed(2)}</p>
                </div>
                <div className="rounded-xl bg-secondary/50 p-2.5">
                  <p className="text-muted-foreground">RSI-14</p>
                  <p className="font-mono font-bold">{stock.rsi_14.toFixed(1)}</p>
                </div>
                <div className="rounded-xl bg-secondary/50 p-2.5">
                  <p className="text-muted-foreground">Risk</p>
                  <p className="font-semibold text-amber-500">{rec.risk_level}</p>
                </div>
              </div>
            </Card>
          </div>

          {/* Financials Chart & Table */}
          {analysis.financials.length > 0 ? (
            <Card>
              <CardHeader>
                <div>
                  <CardTitle className="text-base">Annual Financial Performance</CardTitle>
                  <p className="text-xs text-muted-foreground">
                    Revenue, EBITDA, Net Profit &amp; Operating Margin trends (₹ Crores)
                  </p>
                </div>
              </CardHeader>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-center">
                <FinancialsBarChart data={analysis.financials} />
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border text-left text-xs text-muted-foreground">
                        <th className="pb-2">Fiscal Year</th>
                        <th className="pb-2 text-right">Revenue (Cr)</th>
                        <th className="pb-2 text-right">Net Profit (Cr)</th>
                        <th className="pb-2 text-right">OPM %</th>
                        <th className="pb-2 text-right">EPS (₹)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60 font-mono text-xs">
                      {analysis.financials.map((f) => (
                        <tr key={f.fiscal_year}>
                          <td className="py-2.5 font-semibold font-sans">{f.fiscal_year}</td>
                          <td className="py-2.5 text-right">{f.revenue_cr.toLocaleString("en-IN")}</td>
                          <td className="py-2.5 text-right text-emerald-500">
                            {f.net_profit_cr.toLocaleString("en-IN")}
                          </td>
                          <td className="py-2.5 text-right">{f.operating_margin_pct.toFixed(1)}%</td>
                          <td className="py-2.5 text-right">₹{f.eps.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </Card>
          ) : (
            <Card>
              <CardHeader className="mb-0">
                <div>
                  <CardTitle className="text-base">
                    {stock.exchange === "MCX"
                      ? "MCX Commodity Contract Overview"
                      : "Live Market Profile Loaded"}
                  </CardTitle>
                  <p className="text-xs text-muted-foreground mt-1">
                    {stock.exchange === "MCX"
                      ? "MCX commodity benchmarks are evaluated using live INR-converted pricing, 1m/1D intraday trends, 50/200-DMA, RSI-14, and 52-week range positioning."
                      : "Live price action, 1m/1D intraday feeds, technical indicators, and AI factor scoring are active; annual corporate filings were not returned by upstream for this symbol."}
                  </p>
                </div>
              </CardHeader>
            </Card>
          )}

          {/* Clickable Related Market News */}
          {analysis.related_news && analysis.related_news.length > 0 && (
            <Card className="space-y-3">
              <CardHeader className="mb-0">
                <div className="flex items-center gap-2">
                  <Newspaper className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                  <CardTitle className="text-base">Related Market News for {stock.ticker}</CardTitle>
                </div>
                <Link
                  href="/news"
                  className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline inline-flex items-center gap-0.5"
                >
                  All Market News <ArrowUpRight className="h-3 w-3" />
                </Link>
              </CardHeader>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {analysis.related_news.map((item) => (
                  <a
                    key={item.id}
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group block rounded-xl border border-border/80 bg-background/55 p-3.5 hover:border-sky-500/45 hover:bg-secondary/35 transition-all space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-muted-foreground">{item.source}</span>
                      <Badge tone={ratingTone(item.sentiment)}>{item.sentiment}</Badge>
                    </div>
                    <p className="text-sm font-bold text-foreground group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-colors">
                      {item.title}
                      <ArrowUpRight className="inline-block ml-1 h-3.5 w-3.5 opacity-60" />
                    </p>
                    <p className="text-xs text-muted-foreground line-clamp-2">{item.ai_summary}</p>
                  </a>
                ))}
              </div>
            </Card>
          )}
        </>
      )}
        </>
      )}
    </div>
  );
}

export default function StockAnalysisPage() {
  return (
    <Suspense fallback={<div className="glass-card h-96 rounded-2xl animate-pulse" />}>
      <StockAnalysisContent />
    </Suspense>
  );
}
