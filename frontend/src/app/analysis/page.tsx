"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  BookmarkPlus,
  CheckCircle2,
  RefreshCw,
  Search,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from "lucide-react";

import {
  FactorRadarChart,
  FinancialsBarChart,
  PriceTrendChart,
} from "@/components/charts/StockCharts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { marketApi } from "@/lib/api";
import type { MarketSearchItem, StockAnalysisData } from "@/lib/types";
import { cn, formatCrores, formatINR, formatSignedPct, ratingTone } from "@/lib/utils";
import { useAppStore } from "@/store/useAppStore";

type ExchangeOption = "AUTO" | "NSE" | "BSE" | "MCX";

const QUICK_INSTRUMENTS: Array<{ symbol: string; exchange: ExchangeOption; label: string }> = [
  { symbol: "RELIANCE", exchange: "NSE", label: "RELIANCE" },
  { symbol: "TCS", exchange: "NSE", label: "TCS" },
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
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [watchMessage, setWatchMessage] = useState<string | null>(null);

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
    }
    setShowSuggestions(false);
    setError(null);
    setWatchMessage(null);
    try {
      const data = await marketApi.analyzeStock(clean, targetExchange, forceRefresh);
      setAnalysis(data);
      setActiveTicker(data.stock.ticker);
      setTickerInput(data.stock.ticker);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not analyze ${clean}`);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    loadTicker(urlTicker || activeTicker || "RELIANCE", exchange, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlTicker]);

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
    try {
      await marketApi.addToWatchlist(
        analysis.stock.ticker,
        Math.round(analysis.stock.cmp * 1.12),
        `AI Score ${analysis.recommendation.final_score}/100 (${analysis.recommendation.rating})`
      );
      setWatchMessage(`${analysis.stock.ticker} saved to Watchlist!`);
    } catch (err) {
      setWatchMessage(err instanceof Error ? err.message : "Failed to save");
    }
  }

  const stock = analysis?.stock;
  const rec = analysis?.recommendation;

  return (
    <div className="space-y-6">
      {/* Header & Universal NSE/BSE/MCX Ticker Search */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Stock &amp; Commodity Analysis Cockpit</h1>
          <p className="text-sm text-muted-foreground">
            Live NSE, BSE, and MCX resolution with fundamentals, technical DMA, and AI 0–100 scoring.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            loadTicker(tickerInput, exchange, false);
          }}
          className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full lg:w-auto"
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
          <Button type="submit" className="w-full sm:w-auto">Analyze</Button>
        </form>
      </div>

      {/* Quick Ticker Pills across NSE, BSE, and MCX */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 sm:flex-wrap">
        <span className="shrink-0 text-xs font-medium text-muted-foreground">NSE · BSE · MCX:</span>
        {QUICK_INSTRUMENTS.map((item) => {
          const isActive =
            stock?.ticker === item.symbol &&
            stock?.exchange?.toUpperCase() === item.exchange;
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
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-400"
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
          <p className="text-sm text-rose-400">{error}</p>
        </Card>
      )}

      {analysis && stock && rec && !loading && (
        <>
          {/* Top Summary & AI Recommendation Banner */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
            <Card className="xl:col-span-2 flex flex-col justify-between">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-xl sm:text-2xl font-bold">{stock.name}</h2>
                    <Badge className="font-mono">{stock.exchange}: {stock.ticker}</Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {stock.sector} · {stock.industry} · {stock.market_cap_category}
                  </p>
                  <p className="mt-2 text-sm text-muted-foreground max-w-2xl">
                    {stock.description}
                  </p>
                </div>

                <div className="text-left sm:text-right shrink-0">
                  <div className="flex items-baseline gap-2.5 sm:block">
                    <p className="text-2xl sm:text-3xl font-bold font-mono">{formatINR(stock.cmp)}</p>
                    <p
                      className={cn(
                        "mt-1 inline-flex items-center gap-1 text-sm font-mono font-semibold",
                        stock.day_change_pct >= 0 ? "text-emerald-400" : "text-rose-400"
                      )}
                    >
                      {stock.day_change_pct >= 0 ? (
                        <TrendingUp className="h-4 w-4" />
                      ) : (
                        <TrendingDown className="h-4 w-4" />
                      )}
                      {formatSignedPct(stock.day_change_pct)} today
                    </p>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-2 sm:justify-end">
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
                      Save to Watchlist
                    </Button>
                  </div>
                  {watchMessage && (
                    <p className="mt-1 text-xs text-emerald-400">{watchMessage}</p>
                  )}
                </div>
              </div>

              {/* Required Fundamental / Commodity Metrics Grid */}
              <div className="mt-6 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
                {(stock.exchange === "MCX"
                  ? [
                      { label: "Spot/Bench (INR)", value: formatINR(stock.cmp) },
                      { label: "Prev Close", value: formatINR(stock.prev_close) },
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
                      { label: "CMP", value: formatINR(stock.cmp) },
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
                    className="rounded-xl border border-border/80 bg-background/50 p-3"
                  >
                    <p className="text-[11px] font-medium text-muted-foreground">{m.label}</p>
                    <p className="mt-1 text-sm font-bold font-mono">{m.value}</p>
                  </div>
                ))}
              </div>
            </Card>

            {/* AI Score Card */}
            <Card className="border-emerald-500/25 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    MarketMitra AI Verdict
                  </span>
                  <Badge tone={ratingTone(rec.rating)} className="text-xs px-3 py-1">
                    {rec.signal} · {rec.rating}
                  </Badge>
                </div>

                <div className="mt-4 flex items-end gap-3">
                  <span className="text-5xl font-extrabold font-mono text-emerald-400">
                    {rec.final_score.toFixed(0)}
                  </span>
                  <span className="pb-1.5 text-sm text-muted-foreground">/ 100 Composite Score</span>
                </div>

                <div className="mt-4 space-y-2.5">
                  {[
                    { label: "Fundamental Score", val: rec.fundamental_score, color: "bg-emerald-500" },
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
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                  Why AI recommends {rec.rating}:
                </p>
                <ul className="mt-2 space-y-1.5">
                  {rec.reasons.map((r, i) => (
                    <li key={i} className="flex items-start gap-2 text-xs text-muted-foreground">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400 mt-0.5" />
                      <span>{r}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </Card>
          </div>

          {/* Interactive Charts Row */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card className="lg:col-span-2">
              <CardHeader>
                <div>
                  <CardTitle className="text-base">
                    12-Month Price Action & DMA Overlay (50-DMA / 200-DMA)
                  </CardTitle>
                  <p className="text-xs text-muted-foreground">
                    52W Low: {formatINR(stock.low_52w)} · 52W High: {formatINR(stock.high_52w)} · RSI-14: {stock.rsi_14}
                  </p>
                </div>
              </CardHeader>
              <PriceTrendChart data={analysis.price_history} />
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">AI Multi-Factor Radar</CardTitle>
              </CardHeader>
              <FactorRadarChart score={rec} />
              <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-center">
                <div className="rounded-xl bg-secondary/50 p-2.5">
                  <p className="text-muted-foreground">Beta</p>
                  <p className="font-mono font-bold">{stock.beta.toFixed(2)}</p>
                </div>
                <div className="rounded-xl bg-secondary/50 p-2.5">
                  <p className="text-muted-foreground">Risk Level</p>
                  <p className="font-semibold text-amber-400">{rec.risk_level}</p>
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
                          <td className="py-2.5 text-right text-emerald-400">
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
                      ? "MCX commodity benchmarks are evaluated using live INR-converted pricing, 50/200-DMA trends, RSI-14, and 52-week range positioning."
                      : "Live price action, technical indicators, and AI factor scoring are active; annual corporate filings were not returned by upstream for this symbol."}
                  </p>
                </div>
              </CardHeader>
            </Card>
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
