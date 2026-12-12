"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Gauge, Info, Scale } from "lucide-react";

import { SectorAllocationChart } from "@/components/charts/StockCharts";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import type { PortfolioAnalysis, StockPricePoint } from "@/lib/types";
import { marketApi } from "@/lib/api";
import {
  calculateHoldingPerformance,
  calculateHoldingPricePerformance,
  calculatePortfolioRiskMetrics,
} from "@/lib/portfolioRiskMetrics";
import type { PortfolioHistorySnapshot } from "@/store/useAppStore";
import type { PortfolioHolding } from "@/lib/types";
import { cn, formatINR, formatSignedPct } from "@/lib/utils";

const MARKET_CAP_COLORS: Record<string, string> = {
  "Large Cap": "bg-sky-500",
  "Mid Cap": "bg-indigo-500",
  "Small Cap": "bg-amber-500",
  "Micro Cap": "bg-rose-500",
  Unclassified: "bg-slate-400",
};

function riskTone(value: number, lowerIsSafer = true): string {
  const risk = lowerIsSafer ? value : 100 - value;
  if (risk >= 65) return "text-rose-600 dark:text-rose-400";
  if (risk >= 40) return "text-amber-600 dark:text-amber-400";
  return "text-emerald-600 dark:text-emerald-400";
}

export function HoldingPerformanceMap({
  holdings,
  snapshots,
  userId,
  todayPnl,
  onSelectTicker,
}: {
  holdings: PortfolioHolding[];
  snapshots: PortfolioHistorySnapshot[];
  userId: number | null;
  todayPnl: number;
  onSelectTicker?: (ticker: string) => void;
}) {
  const [range, setRange] = useState<"1D" | "1M" | "3M" | "1Y">("1D");
  const [filter, setFilter] = useState<"All" | "Gainers" | "Losers">("All");
  const [sortBy, setSortBy] = useState<"Weight" | "P&L">("Weight");
  const [priceHistoryByTicker, setPriceHistoryByTicker] = useState<Record<string, StockPricePoint[]>>({});
  const [priceHistoryErrors, setPriceHistoryErrors] = useState<Record<string, string>>({});
  const [loadingPriceHistory, setLoadingPriceHistory] = useState(false);
  const tickerKey = [...new Set(holdings.map((holding) => holding.ticker.toUpperCase()))].sort().join(",");

  useEffect(() => {
    if (userId === null || range === "1D") return;
    const tickers = tickerKey ? tickerKey.split(",") : [];
    const pendingTickers = tickers.filter((ticker) => priceHistoryByTicker[ticker] === undefined);
    if (pendingTickers.length === 0) return;

    let active = true;
    let nextIndex = 0;
    const results: Record<string, StockPricePoint[]> = {};
    const errors: Record<string, string> = {};
    setLoadingPriceHistory(true);

    async function fetchNextHistory(): Promise<void> {
      while (active && nextIndex < pendingTickers.length) {
        const ticker = pendingTickers[nextIndex];
        nextIndex += 1;
        try {
          const analysis = await marketApi.analyzeStock(ticker, "AUTO", true);
          results[ticker] = analysis.price_history.filter((point) => Boolean(point.date));
          if (results[ticker].length === 0) {
            errors[ticker] = "The market data source returned no dated price history.";
          }
        } catch (error) {
          results[ticker] = [];
          errors[ticker] = error instanceof Error ? error.message : "Price history request failed.";
        }
      }
    }

    void Promise.all(
      Array.from({ length: Math.min(5, pendingTickers.length) }, () => fetchNextHistory())
    ).then(() => {
      if (active) {
        setPriceHistoryByTicker((current) => ({ ...current, ...results }));
        setPriceHistoryErrors((current) => ({ ...current, ...errors }));
      }
    }).finally(() => {
      if (active) setLoadingPriceHistory(false);
    });

    return () => {
      active = false;
    };
  }, [priceHistoryByTicker, range, tickerKey, userId]);

  const performance = userId === null || range === "1D"
    ? []
    : [
        ...calculateHoldingPerformance(snapshots, userId, holdings, range),
        ...calculateHoldingPricePerformance(holdings, priceHistoryByTicker, range),
      ];
  const performanceByTicker = new Map(performance.map((item) => [item.ticker, item]));
  const rows = holdings
    .map((holding) => {
      const historical = performanceByTicker.get(holding.ticker);
      const movePct = range === "1D"
        ? holding.day_pnl_pct ?? (holding.prev_close ? ((holding.cmp - holding.prev_close) / holding.prev_close) * 100 : null)
        : historical?.returnPct ?? null;
      const movePoints = range === "1D"
        ? holding.cmp - (holding.prev_close ?? holding.cmp)
        : historical?.priceChange ?? null;
      return { holding, movePct, movePoints };
    })
    .filter(({ movePct }) => filter === "All" || (filter === "Gainers" ? (movePct ?? 0) > 0 : (movePct ?? 0) < 0))
    .sort((a, b) => sortBy === "P&L"
      ? b.holding.pnl - a.holding.pnl
      : b.holding.weight_pct - a.holding.weight_pct);
  const maxMove = Math.max(...rows.map((row) => Math.abs(row.movePct ?? 0)), 0.01);
  const ranges = ["1D", "1M", "3M", "1Y"] as const;

  return (
    <section className="space-y-3 rounded-xl border border-[#cbe0ee] bg-[#fafdfe] p-3 sm:p-4 xl:space-y-5 xl:rounded-2xl xl:p-5 xl:shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Gauge className="h-4 w-4 text-sky-600" />
          <div>
            <h3 className="text-base font-bold xl:text-lg">Performance by Holding</h3>
            <p className="text-[10px] text-muted-foreground">Select a row for an AI quant audit</p>
          </div>
          <span className={cn("num-tabular rounded-lg px-2.5 py-1.5 text-[10px] font-bold", todayPnl >= 0 ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700")}>
            Today {todayPnl >= 0 ? "+" : ""}{formatINR(todayPnl, 0)}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <div role="group" aria-label="Holding performance period" className="flex rounded-lg border border-[#cbe0ee] bg-[#f0f7fc] p-0.5">
            {ranges.map((item) => (
              <button key={item} type="button" aria-pressed={range === item} onClick={() => setRange(item)}
                className={cn("rounded-md px-2 py-1 text-[10px] font-semibold", range === item ? "bg-white text-sky-700 shadow-sm" : "text-slate-500 hover:text-slate-900")}>
                {item}
              </button>
            ))}
          </div>
          {(["All", "Gainers", "Losers"] as const).map((item) => (
            <button key={item} type="button" aria-pressed={filter === item} onClick={() => setFilter(item)}
              className={cn("rounded-lg px-2 py-1 text-[10px] font-semibold", filter === item ? "bg-[#dceefb] text-sky-700" : "text-slate-500 hover:bg-[#f0f7fc]")}>
              {item === "All" ? `All (${holdings.length})` : item}
            </button>
          ))}
          <select
            aria-label="Sort holdings"
            value={sortBy}
            onChange={(event) => setSortBy(event.target.value as "Weight" | "P&L")}
            className="rounded-lg border border-[#cbe0ee] bg-white px-2 py-1 text-[10px] font-semibold text-slate-600"
          >
            <option value="Weight">Sort: Weight</option>
            <option value="P&L">Sort: ₹ P&amp;L</option>
          </select>
        </div>
      </div>
      {rows.length ? (
        <>
          <div className="divide-y divide-[#cbe0ee] overflow-hidden rounded-xl border border-[#cbe0ee] md:hidden">
            {rows.map(({ holding, movePct }) => {
              const positive = (movePct ?? 0) >= 0;
              const width = Math.min(50, (Math.abs(movePct ?? 0) / maxMove) * 50);
              const previousClose = holding.prev_close
                ? formatINR(holding.prev_close, 2)
                : "—";
              return (
                <button
                  key={holding.ticker}
                  type="button"
                  title={`${holding.name} · ${holding.sector}`}
                  onClick={() => onSelectTicker?.(holding.ticker)}
                  className={cn(
                    "w-full bg-white/70 p-3 text-left transition-colors hover:bg-[#f0f7fc]",
                    onSelectTicker && "cursor-pointer focus:outline-none focus:ring-2 focus:ring-sky-500"
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="num-tabular text-base font-bold text-slate-900">{holding.ticker}</span>
                        <span className="num-tabular rounded-md border border-[#cbe0ee] bg-[#f0f7fc] px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                          {holding.weight_pct.toFixed(1)}%
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-sm text-slate-500">{holding.name}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <span className={cn("num-tabular rounded-md px-1.5 py-0.5 text-[10px] font-bold", holding.pnl_pct >= 0 ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700")}>
                        {formatSignedPct(holding.pnl_pct)}
                      </span>
                      <p className={cn("num-tabular mt-1 text-xs font-semibold", holding.pnl >= 0 ? "text-emerald-700" : "text-rose-600")}>
                        {holding.pnl >= 0 ? "+" : ""}{formatINR(holding.pnl, 0)}
                      </p>
                    </div>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-2 border-t border-[#cbe0ee] pt-2">
                    <div className="min-w-0">
                      <p className="text-[10px] font-medium text-slate-500">LTP / Prev</p>
                      <p className="num-tabular truncate text-xs font-semibold text-slate-900">
                        {formatINR(holding.cmp, 2)} <span className="font-normal text-slate-500">/ {previousClose}</span>
                      </p>
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center justify-between gap-1">
                        <p className="text-[10px] font-medium text-slate-500">Move · {range}</p>
                        <p className={cn("num-tabular truncate text-[10px] font-semibold", movePct === null ? "text-slate-400" : positive ? "text-emerald-700" : "text-rose-600")}>
                          {movePct === null ? "Unavailable" : formatSignedPct(movePct)}
                        </p>
                      </div>
                      <div className="relative mt-1 h-1.5 rounded-full bg-[#e1eff8]">
                        <span className="absolute inset-y-0 left-1/2 w-px bg-slate-400/70" />
                        {movePct !== null && (
                          <span
                            className={cn("absolute inset-y-0 rounded-full", positive ? "bg-emerald-500" : "bg-rose-500")}
                            style={{ left: positive ? "50%" : `${50 - width}%`, width: `${width}%` }}
                          />
                        )}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
          <div className="hidden md:block">
          <table className="w-full min-w-[700px] text-left text-xs">
            <thead className="sticky top-0 z-10 bg-[#fafdfe] text-[10px] uppercase tracking-wide text-slate-500">
              <tr className="border-b border-[#cbe0ee]">
                <th className="px-2 py-2 font-semibold">Stock &amp; Weight</th>
                <th className="px-2 py-2 text-right font-semibold">LTP / Prev</th>
                <th className="px-2 py-2 font-semibold">Move · {range}</th>
                <th className="px-2 py-2 text-right font-semibold">Return &amp; P&amp;L</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#cbe0ee]/70">
              {rows.map(({ holding, movePct }) => {
                const positive = (movePct ?? 0) >= 0;
                const width = Math.min(50, (Math.abs(movePct ?? 0) / maxMove) * 50);
                const normalizedTicker = holding.ticker.toUpperCase();
                const historyLoaded = priceHistoryByTicker[normalizedTicker] !== undefined;
                const historyError = priceHistoryErrors[normalizedTicker];
                return (
                  <tr key={holding.ticker} role={onSelectTicker ? "button" : undefined} tabIndex={onSelectTicker ? 0 : undefined}
                    onClick={() => onSelectTicker?.(holding.ticker)}
                    onKeyDown={(event) => {
                      if (onSelectTicker && (event.key === "Enter" || event.key === " ")) {
                        event.preventDefault();
                        onSelectTicker(holding.ticker);
                      }
                    }}
                    title={`${holding.name} · ${holding.sector}`}
                    className={cn("transition-colors hover:bg-[#f0f7fc]", onSelectTicker && "cursor-pointer focus:bg-[#f0f7fc] focus:outline-none")}>
                    <td className="px-2 py-2.5">
                      <div className="flex items-center gap-2">
                        <span className="num-tabular text-sm font-bold text-slate-900">{holding.ticker}</span>
                        <span className="num-tabular rounded-md border border-[#cbe0ee] bg-[#f0f7fc] px-1.5 py-0.5 text-[9px] font-bold text-slate-600">{holding.weight_pct.toFixed(1)}%</span>
                      </div>
                      <span className="block max-w-[190px] truncate text-xs text-slate-500">{holding.name}</span>
                    </td>
                    <td className="num-tabular px-2 py-2 text-right">
                      <span className="font-semibold text-slate-900">{formatINR(holding.cmp, 2)}</span>
                      <span className="block text-[10px] text-slate-500">{holding.prev_close ? formatINR(holding.prev_close, 2) : "—"}</span>
                    </td>
                    <td className="px-2 py-2">
                      <div className="relative h-2 w-full max-w-[120px] rounded-full bg-[#e1eff8]" aria-label={`${holding.ticker} move ${movePct === null ? "unavailable" : formatSignedPct(movePct)}`}>
                        <span className="absolute inset-y-0 left-1/2 w-px bg-slate-400/70" />
                        {movePct !== null && <span className={cn("absolute inset-y-0 rounded-full", positive ? "bg-emerald-500" : "bg-rose-500")}
                          style={{ left: positive ? "50%" : `${50 - width}%`, width: `${width}%` }} />}
                      </div>
                      <span
                        title={historyError}
                        className={cn("num-tabular mt-0.5 block text-[10px] font-semibold", movePct === null ? "text-slate-400" : positive ? "text-emerald-700" : "text-rose-600")}
                      >
                        {movePct !== null
                          ? formatSignedPct(movePct)
                          : loadingPriceHistory && !historyLoaded
                            ? "Loading history…"
                            : "History unavailable"}
                      </span>
                    </td>
                    <td className="px-2 py-2 text-right">
                      <span className={cn("num-tabular rounded-md px-1.5 py-0.5 text-[10px] font-bold", holding.pnl_pct >= 0 ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700")}>{formatSignedPct(holding.pnl_pct)}</span>
                      <span className={cn("num-tabular mt-1 block text-[10px] font-semibold", holding.pnl >= 0 ? "text-emerald-700" : "text-rose-600")}>
                        {holding.pnl >= 0 ? "+" : ""}{formatINR(holding.pnl, 0)}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        </>
      ) : (
        <p className="rounded-lg border border-dashed border-[#cbe0ee] px-3 py-5 text-center text-xs text-slate-500">
          {holdings.length ? "No holdings match this filter." : "Add holdings in Portfolio Analyzer to see performance here."}
        </p>
      )}
      <p className="text-[9px] leading-relaxed text-slate-500">
        Period moves use dated live market prices, with saved portfolio snapshots as a fallback. Return and P&amp;L show total holding performance.
      </p>
    </section>
  );
}

export function PortfolioIntelligence({
  data,
  snapshots,
  userId,
  showSectorAllocation = true,
}: {
  data: PortfolioAnalysis;
  snapshots: PortfolioHistorySnapshot[];
  userId: number | null;
  showSectorAllocation?: boolean;
}) {
  const historyMetrics = calculatePortfolioRiskMetrics(snapshots, userId ?? -1);
  const totalValue = data.current_value;
  const marketCaps = new Map<string, number>();
  for (const holding of data.holdings) {
    const category = holding.market_cap_category || "Unclassified";
    marketCaps.set(category, (marketCaps.get(category) ?? 0) + holding.current_value);
  }
  const marketCapAllocation = [...marketCaps.entries()]
    .map(([category, value]) => ({
      category,
      value,
      weight: totalValue > 0 ? (value / totalValue) * 100 : 0,
    }))
    .sort((a, b) => b.weight - a.weight);

  const weightedBeta =
    totalValue > 0
      ? data.holdings.reduce(
          (sum, holding) => sum + holding.current_value * (holding.beta ?? 1),
          0
        ) / totalValue
      : null;
  const largestHolding = [...data.holdings].sort(
    (a, b) => b.weight_pct - a.weight_pct
  )[0];
  const largestSector = data.sector_allocation[0];
  const healthScore = Math.round(
    Math.max(
      0,
      Math.min(100, data.diversification_score * 0.65 + (100 - data.risk_score) * 0.35)
    )
  );
  const equalSectorWeight =
    data.sector_allocation.length > 0 ? 100 / data.sector_allocation.length : 0;
  const overweightSectors = data.sector_allocation.filter(
    (sector) => sector.weight_pct > equalSectorWeight + 10
  );
  const underweightSectors = data.sector_allocation.filter(
    (sector) => sector.weight_pct < equalSectorWeight - 10
  );

  return (
    <section aria-labelledby="portfolio-intelligence-heading" className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <Gauge className="h-4 w-4 text-sky-600 dark:text-sky-400" />
            <h2 id="portfolio-intelligence-heading" className="text-base font-bold">
              Portfolio Intelligence
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Allocation, concentration and risk diagnostics for your current holdings
          </p>
        </div>
        <Badge className="text-[10px]">Model diagnostics · not investment advice</Badge>
      </div>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Card className="flex items-center gap-3 p-3.5 sm:p-4">
          <div
            className="grid h-14 w-14 shrink-0 place-items-center rounded-full"
            style={{
              background: `conic-gradient(#0ea5e9 ${healthScore * 3.6}deg, hsl(var(--secondary)) 0deg)`,
            }}
            role="img"
            aria-label={`Portfolio health score ${healthScore} out of 100`}
          >
            <div className="grid h-10 w-10 place-items-center rounded-full bg-card font-mono text-sm font-bold">
              {healthScore}
            </div>
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold">Health score</p>
            <p className={cn("text-[11px] font-medium", riskTone(healthScore, false))}>
              {healthScore >= 70 ? "Balanced" : healthScore >= 45 ? "Needs attention" : "High risk"}
            </p>
            <p className="text-[10px] text-muted-foreground">Diversification + risk blend</p>
          </div>
        </Card>

        <Card className="p-3.5 sm:p-4">
          <p className="text-xs font-semibold text-muted-foreground">Beta vs NIFTY 50</p>
          <p className={cn("mt-1 font-mono text-xl font-bold", weightedBeta === null ? "" : riskTone(weightedBeta * 50))}>
            {weightedBeta === null ? "—" : weightedBeta.toFixed(2)}
          </p>
          <p className="text-[10px] text-muted-foreground">
            {weightedBeta === null ? "No holdings data" : weightedBeta > 1 ? "Historically more sensitive" : "Historically less sensitive"}
          </p>
        </Card>

        <Card className="p-3.5 sm:p-4">
          <p className="text-xs font-semibold text-muted-foreground">Concentration risk</p>
          <p className={cn("mt-1 font-mono text-xl font-bold", riskTone(largestHolding?.weight_pct ?? 0))}>
            {largestHolding ? `${largestHolding.weight_pct.toFixed(1)}%` : "—"}
          </p>
          <p className="truncate text-[10px] text-muted-foreground">
            {largestHolding ? `${largestHolding.ticker} · ${largestSector?.sector ?? "largest holding"}` : "No holdings data"}
          </p>
        </Card>

        <Card className="p-3.5 sm:p-4">
          <p className="text-xs font-semibold text-muted-foreground">Sharpe ratio</p>
          <p className={cn(
            "mt-1 font-mono text-xl font-bold",
            historyMetrics.sharpeRatio === null
              ? "text-muted-foreground"
              : historyMetrics.sharpeRatio >= 1
                ? "text-emerald-600 dark:text-emerald-400"
                : historyMetrics.sharpeRatio >= 0
                  ? "text-amber-600 dark:text-amber-400"
                  : "text-rose-600 dark:text-rose-400"
          )}>
            {historyMetrics.sharpeRatio === null ? "—" : historyMetrics.sharpeRatio.toFixed(2)}
          </p>
          <p className="text-[10px] text-muted-foreground">
            {historyMetrics.sharpeRatio === null
              ? `${historyMetrics.observationCount}/20 daily intervals`
              : "Annualized · 6% risk-free rate"}
          </p>
        </Card>
      </div>

      <div className={cn("grid grid-cols-1 gap-3", showSectorAllocation && "lg:grid-cols-2")}>
        {showSectorAllocation && (
          <Card className="min-w-0">
            <CardHeader>
              <CardTitle className="text-sm">Sector allocation</CardTitle>
              <span className="text-[10px] text-muted-foreground">{data.sector_allocation.length} sectors</span>
            </CardHeader>
            {data.sector_allocation.length ? (
              <SectorAllocationChart data={data.sector_allocation} />
            ) : (
              <p className="text-xs text-muted-foreground">No sector data available.</p>
            )}
          </Card>
        )}
        <Card className="space-y-3">
          <CardHeader>
            <CardTitle className="text-sm">Market-cap allocation</CardTitle>
            <span className="text-[10px] text-muted-foreground">By portfolio value</span>
          </CardHeader>
          {marketCapAllocation.length ? (
            <>
              <div
                className="flex h-3 overflow-hidden rounded-full bg-secondary"
                role="img"
                aria-label={marketCapAllocation.map((item) => `${item.category} ${item.weight.toFixed(1)}%`).join(", ")}
              >
                {marketCapAllocation.map((item) => (
                  <span
                    key={item.category}
                    className={MARKET_CAP_COLORS[item.category] ?? MARKET_CAP_COLORS.Unclassified}
                    style={{ width: `${item.weight}%` }}
                    title={`${item.category}: ${item.weight.toFixed(1)}%`}
                  />
                ))}
              </div>
              <div className="space-y-2">
                {marketCapAllocation.map((item) => (
                  <div key={item.category} className="flex items-center gap-2 text-xs">
                    <span className={cn("h-2.5 w-2.5 shrink-0 rounded-sm", MARKET_CAP_COLORS[item.category] ?? MARKET_CAP_COLORS.Unclassified)} />
                    <span className="min-w-0 flex-1 truncate">{item.category}</span>
                    <span className="font-mono text-muted-foreground">{formatINR(item.value, 0)}</span>
                    <span className="w-12 text-right font-mono font-semibold">{item.weight.toFixed(1)}%</span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="text-xs text-muted-foreground">Market-cap classification is unavailable.</p>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <Card className="space-y-2.5">
          <CardHeader>
            <CardTitle className="text-sm">Risk &amp; return metrics</CardTitle>
          </CardHeader>
          <div className="flex items-center justify-between gap-2 rounded-lg bg-secondary/40 px-3 py-2">
            <span className="text-xs">Max drawdown</span>
            <span className={cn(
              "text-right font-mono text-xs font-semibold",
              historyMetrics.maxDrawdownPct === null
                ? "text-muted-foreground"
                : historyMetrics.maxDrawdownPct >= 20
                  ? "text-rose-600 dark:text-rose-400"
                  : historyMetrics.maxDrawdownPct >= 10
                    ? "text-amber-600 dark:text-amber-400"
                    : "text-emerald-600 dark:text-emerald-400"
            )}>
              {historyMetrics.maxDrawdownPct === null
                ? "—"
                : `-${historyMetrics.maxDrawdownPct.toFixed(2)}%`}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 rounded-lg bg-secondary/40 px-3 py-2">
            <span className="text-xs">Annual return range*</span>
            <span className="text-right font-mono text-[10px] font-semibold text-muted-foreground">
              {historyMetrics.historicalAnnualReturnRange
                ? `${historyMetrics.historicalAnnualReturnRange[0].toFixed(1)}% to ${historyMetrics.historicalAnnualReturnRange[1].toFixed(1)}%`
                : "Building history"}
            </span>
          </div>
          <div className="flex items-start gap-2 rounded-lg border border-sky-500/20 bg-sky-500/5 p-2.5 text-[10px] leading-relaxed text-muted-foreground">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
            Values are captured and synced to your account once per IST day when you open this page. Sharpe needs 20 daily intervals; annual range needs 120 intervals over 6+ months. Returns adjust invested-basis changes as approximate cash flows. *Historical range, not a forecast.
          </div>
        </Card>

        <Card className="space-y-2.5 lg:col-span-2">
          <CardHeader>
            <div className="flex items-center gap-2">
              <Scale className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <CardTitle className="text-sm">Sector balance &amp; rebalancing watch</CardTitle>
            </div>
          </CardHeader>
          <p className="text-[10px] leading-relaxed text-muted-foreground">
            Over/underweight flags compare sectors with an equal-weight reference across your held sectors (±10 percentage points); this is a diagnostic, not a recommended target.
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="rounded-lg border border-rose-500/20 bg-rose-500/5 p-2.5">
              <p className="mb-1.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300">Overweight</p>
              {overweightSectors.length ? overweightSectors.map((sector) => (
                <p key={sector.sector} className="flex justify-between gap-2 py-0.5 text-xs">
                  <span className="truncate">{sector.sector}</span>
                  <span className="font-mono font-semibold">{sector.weight_pct.toFixed(1)}%</span>
                </p>
              )) : <p className="text-[10px] text-muted-foreground">No material overweights vs reference.</p>}
            </div>
            <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-2.5">
              <p className="mb-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">Underweight</p>
              {underweightSectors.length ? underweightSectors.map((sector) => (
                <p key={sector.sector} className="flex justify-between gap-2 py-0.5 text-xs">
                  <span className="truncate">{sector.sector}</span>
                  <span className="font-mono font-semibold">{sector.weight_pct.toFixed(1)}%</span>
                </p>
              )) : <p className="text-[10px] text-muted-foreground">No material underweights vs reference.</p>}
            </div>
          </div>
          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold">Suggestions to review</p>
            {(data.overexposure_alerts.length ? data.overexposure_alerts : data.suggestions).slice(0, 3).map((suggestion, index) => (
              <div key={`${index}:${suggestion}`} className="flex items-start gap-2 rounded-lg bg-secondary/40 px-2.5 py-2 text-[11px] leading-relaxed">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>{suggestion}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </section>
  );
}
