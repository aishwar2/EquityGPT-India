"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Filter, RotateCcw, Sparkles, TrendingDown, TrendingUp } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { marketApi } from "@/lib/api";
import type { DashboardData, ScannerAdvisory, StockItem } from "@/lib/types";
import { cn, formatCrores, formatINR, formatSignedPct, ratingTone } from "@/lib/utils";

const PRESETS = [
  { key: "", label: "All Stocks" },
  { key: "growth", label: "Top Growth Stocks" },
  { key: "value", label: "Value Stocks" },
  { key: "momentum", label: "Momentum Stocks" },
  { key: "dividend", label: "Dividend Stocks" },
];

function TopMoversCard({
  title,
  movers,
  direction,
}: {
  title: string;
  movers: StockItem[];
  direction: "gainers" | "losers";
}) {
  const isGainer = direction === "gainers";
  const maxMove = Math.max(...movers.slice(0, 10).map((stock) => Math.abs(stock.day_change_pct)), 1);

  return (
    <Card className={cn("space-y-3", isGainer ? "border-emerald-500/25" : "border-rose-500/25")}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {isGainer ? (
            <TrendingUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <TrendingDown className="h-4 w-4 text-rose-600 dark:text-rose-400" />
          )}
          <h2 className="text-base font-bold">{title}</h2>
        </div>
        <Badge tone={isGainer
          ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
          : "border-rose-500/30 bg-rose-500/15 text-rose-700 dark:text-rose-400"}>
          {Math.min(10, movers.length)} stocks
        </Badge>
      </div>
      <div className="max-h-[560px] divide-y divide-border/60 overflow-y-auto">
        {movers.slice(0, 10).map((stock, index) => {
          const barPct = Math.min(100, Math.round((Math.abs(stock.day_change_pct) / maxMove) * 100));
          return (
            <Link
              key={`${direction}:${stock.ticker}`}
              href={`/analysis?ticker=${encodeURIComponent(stock.ticker)}`}
              className="flex items-center justify-between gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-secondary/35"
            >
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <span className={cn(
                  "num-tabular inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-xs font-bold",
                  isGainer
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                    : "bg-rose-500/15 text-rose-700 dark:text-rose-400"
                )}>
                  {index + 1}
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-sm font-bold text-foreground">{stock.ticker}</p>
                    {stock.ai_rating && <Badge tone={ratingTone(stock.ai_rating)} className="shrink-0 text-[10px] py-0 px-1.5">{stock.ai_rating}</Badge>}
                  </div>
                  <p className="truncate text-xs text-muted-foreground">{stock.name} · {stock.sector}</p>
                </div>
              </div>
              <div className="w-24 shrink-0 text-right">
                <p className="num-tabular text-xs font-semibold">{formatINR(stock.cmp)}</p>
                <p className={cn("num-tabular text-xs font-bold", isGainer ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")}>
                  {formatSignedPct(stock.day_change_pct)}
                </p>
                <div className="mt-1 h-1 overflow-hidden rounded-full bg-secondary">
                  <div className={cn("h-full rounded-full", isGainer ? "bg-emerald-500" : "bg-rose-500")} style={{ width: `${barPct}%` }} />
                </div>
              </div>
            </Link>
          );
        })}
        {movers.length === 0 && (
          <p className="py-6 text-center text-sm text-muted-foreground">Mover data is not available.</p>
        )}
      </div>
    </Card>
  );
}

export default function MarketScannerPage() {
  const [preset, setPreset] = useState("");
  const [maxPe, setMaxPe] = useState("");
  const [minRoe, setMinRoe] = useState("");
  const [maxDebt, setMaxDebt] = useState("");
  const [minRevGrowth, setMinRevGrowth] = useState("");
  const [mcapCategory, setMcapCategory] = useState("All");
  const [sector, setSector] = useState("All");
  const [sectors, setSectors] = useState<string[]>([]);
  const [advisory, setAdvisory] = useState<ScannerAdvisory | null>(null);
  const [items, setItems] = useState<StockItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [dashboardData, setDashboardData] = useState<DashboardData | null>(null);
  const [moversLoading, setMoversLoading] = useState(true);
  const [moversError, setMoversError] = useState<string | null>(null);

  async function loadMarketMovers() {
    setMoversLoading(true);
    setMoversError(null);
    try {
      setDashboardData(await marketApi.getDashboard());
    } catch (error) {
      setMoversError(error instanceof Error ? error.message : "Unable to load market movers.");
    } finally {
      setMoversLoading(false);
    }
  }

  async function runScan(overridePreset?: string, overrideSector?: string) {
    setLoading(true);
    const activePreset = overridePreset !== undefined ? overridePreset : preset;
    const activeSector = overrideSector !== undefined ? overrideSector : sector;
    try {
      const res = await marketApi.scanStocks({
        preset: activePreset || undefined,
        max_pe: maxPe ? Number(maxPe) : undefined,
        min_roe: minRoe ? Number(minRoe) : undefined,
        max_debt_equity: maxDebt ? Number(maxDebt) : undefined,
        min_revenue_growth: minRevGrowth ? Number(minRevGrowth) : undefined,
        market_cap_category: mcapCategory !== "All" ? mcapCategory : undefined,
        sector: activeSector !== "All" ? activeSector : undefined,
      });
      setItems(res.items);
      if (res.advisory) setAdvisory(res.advisory);
      if (res.sectors?.length) setSectors(res.sectors);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const initialSector =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("sector") || "All"
        : "All";
    if (initialSector !== "All") {
      setSector(initialSector);
    }
    runScan("", initialSector);
    void loadMarketMovers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function resetAll() {
    setPreset("");
    setMaxPe("");
    setMinRoe("");
    setMaxDebt("");
    setMinRevGrowth("");
    setMcapCategory("All");
    setSector("All");
    marketApi.scanStocks({}).then((res) => {
      setItems(res.items);
      if (res.advisory) setAdvisory(res.advisory);
    });
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <Filter className="h-6 w-6 text-sky-600 dark:text-sky-400" />
          Smart Quant Market Scanner
        </h1>
        <p className="text-sm text-muted-foreground">
          AI Buy &amp; Sell-Fast advisory with Lower/Upper Circuit bands, plus multi-factor screening across NSE, BSE, and MCX.
        </p>
      </div>

      {/* Smart AI Advisory: 4+ Buy Picks with Circuits & Sell Fast Alerts */}
      {advisory && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          <Card className="border-emerald-500/30 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <h2 className="text-base font-bold">
                  Top {advisory.buy_picks.length} Stocks to Buy · Lower &amp; Upper Circuit
                </h2>
              </div>
              <Badge tone="border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
                BUY PICKS ({advisory.buy_picks.length})
              </Badge>
            </div>

            <div className="space-y-2.5 max-h-[680px] overflow-y-auto pr-1">
              {advisory.buy_picks.map((pick) => (
                <Link
                  key={`buy:${pick.ticker}`}
                  href={`/analysis?ticker=${encodeURIComponent(pick.ticker)}&exchange=${encodeURIComponent(pick.exchange)}`}
                  className="block rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3 hover:border-emerald-500/45 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-sm text-foreground">{pick.ticker}</span>
                        <Badge className="text-[10px] font-mono">{pick.exchange}</Badge>
                        <Badge tone={ratingTone(pick.ai_rating)}>
                          {pick.ai_rating} ({pick.ai_score.toFixed(0)})
                        </Badge>
                      </div>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {pick.name} · {pick.sector}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-mono text-sm font-bold">{formatINR(pick.cmp)}</p>
                      <p
                        className={cn(
                          "font-mono text-[11px] font-semibold",
                          pick.day_change_pct >= 0 ? "text-emerald-400" : "text-rose-400"
                        )}
                      >
                        {formatSignedPct(pick.day_change_pct)}
                      </p>
                    </div>
                  </div>

                  <div className="mt-2 grid grid-cols-3 gap-2 rounded-lg border border-border/60 bg-background/50 px-2.5 py-1.5 text-[11px] font-mono">
                    <div>
                      <span className="block font-sans text-[10px] text-muted-foreground">Lower Circuit</span>
                      <span className="font-semibold text-rose-400">{formatINR(pick.lower_circuit)}</span>
                    </div>
                    <div className="text-center">
                      <span className="block font-sans text-[10px] text-muted-foreground">Band</span>
                      <span className="font-semibold">±{pick.circuit_band_pct.toFixed(0)}%</span>
                    </div>
                    <div className="text-right">
                      <span className="block font-sans text-[10px] text-muted-foreground">Upper Circuit</span>
                      <span className="font-semibold text-emerald-400">{formatINR(pick.upper_circuit)}</span>
                    </div>
                  </div>

                  <p className="mt-1.5 text-[11px] text-muted-foreground line-clamp-1">
                    {pick.reason}
                  </p>
                </Link>
              ))}
            </div>
          </Card>

          <Card className="border-rose-500/30 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <TrendingDown className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                <h2 className="text-base font-bold">
                  Top {advisory.sell_fast_picks.length} Stocks to Reduce / Sell · Exit Alerts
                </h2>
              </div>
              <Badge tone="border-rose-500/30 bg-rose-500/15 text-rose-700 dark:text-rose-400">
                REDUCE / SELL ({advisory.sell_fast_picks.length})
              </Badge>
            </div>

            <div className="space-y-2.5 max-h-[680px] overflow-y-auto pr-1">
              {advisory.sell_fast_picks.map((pick) => (
                <Link
                  key={`sell:${pick.ticker}`}
                  href={`/analysis?ticker=${encodeURIComponent(pick.ticker)}&exchange=${encodeURIComponent(pick.exchange)}`}
                  className="block rounded-xl border border-rose-500/20 bg-rose-500/5 p-3 hover:border-rose-500/45 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-sm text-foreground">{pick.ticker}</span>
                        <Badge className="text-[10px] font-mono">{pick.exchange}</Badge>
                        <Badge tone="border-rose-500/30 bg-rose-500/15 text-rose-400">
                          {pick.urgency || "Sell Fast"} · {pick.ai_score.toFixed(0)}
                        </Badge>
                      </div>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {pick.name} · {pick.sector}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-mono text-sm font-bold">{formatINR(pick.cmp)}</p>
                      <p
                        className={cn(
                          "font-mono text-[11px] font-semibold",
                          pick.day_change_pct >= 0 ? "text-emerald-400" : "text-rose-400"
                        )}
                      >
                        {formatSignedPct(pick.day_change_pct)}
                      </p>
                    </div>
                  </div>

                  <div className="mt-2 grid grid-cols-3 gap-2 rounded-lg border border-border/60 bg-background/50 px-2.5 py-1.5 text-[11px] font-mono">
                    <div>
                      <span className="block font-sans text-[10px] text-muted-foreground">Lower Circuit</span>
                      <span className="font-semibold text-rose-400">{formatINR(pick.lower_circuit)}</span>
                    </div>
                    <div className="text-center">
                      <span className="block font-sans text-[10px] text-muted-foreground">Band</span>
                      <span className="font-semibold">±{pick.circuit_band_pct.toFixed(0)}%</span>
                    </div>
                    <div className="text-right">
                      <span className="block font-sans text-[10px] text-muted-foreground">Upper Circuit</span>
                      <span className="font-semibold text-emerald-400">{formatINR(pick.upper_circuit)}</span>
                    </div>
                  </div>

                  <p className="mt-1.5 flex items-center gap-1 text-[11px] text-rose-300 dark:text-rose-300 text-rose-700 line-clamp-1">
                    <AlertTriangle className="h-3 w-3 shrink-0" />
                    <span>{pick.reason}</span>
                  </p>
                </Link>
              ))}
            </div>

            <p className="text-[11px] text-muted-foreground pt-1">
              {advisory.note}
            </p>
          </Card>
        </div>
      )}

      <section className="space-y-3">
        <div>
          <h2 className="text-lg font-bold tracking-tight">Top 10 Gainers &amp; Losers</h2>
          <p className="text-sm text-muted-foreground">Live market movers, ranked by today&apos;s percentage change.</p>
        </div>
        {moversLoading ? (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <Card className="h-72 animate-pulse bg-secondary/30" />
            <Card className="h-72 animate-pulse bg-secondary/30" />
          </div>
        ) : moversError ? (
          <Card className="border-rose-500/30">
            <p className="text-sm text-rose-600 dark:text-rose-400">{moversError}</p>
          </Card>
        ) : dashboardData ? (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <TopMoversCard title="Top 10 Gainers" movers={dashboardData.top_gainers} direction="gainers" />
            <TopMoversCard title="Top 10 Losers" movers={dashboardData.top_losers ?? []} direction="losers" />
          </div>
        ) : null}
      </section>

      {/* Strategy Presets */}
      <div className="flex items-center sm:flex-wrap gap-2 overflow-x-auto no-scrollbar pb-1">
        {PRESETS.map((p) => (
          <button
            key={p.label}
            onClick={() => {
              setPreset(p.key);
              runScan(p.key);
            }}
            className={cn(
              "shrink-0 inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-all",
              preset === p.key
                ? "border-sky-500/40 bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950"
                : "border-border bg-card text-muted-foreground hover:text-foreground"
            )}
          >
            <Sparkles className="h-3.5 w-3.5" />
            {p.label}
          </button>
        ))}
      </div>

      {/* Filter Controls */}
      <Card>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div>
            <label className="text-[11px] font-medium text-muted-foreground">Max PE Ratio</label>
            <Input
              type="number"
              placeholder="e.g., 35"
              value={maxPe}
              onChange={(e) => setMaxPe(e.target.value)}
            />
          </div>
          <div>
            <label className="text-[11px] font-medium text-muted-foreground">Min ROE (%)</label>
            <Input
              type="number"
              placeholder="e.g., 15"
              value={minRoe}
              onChange={(e) => setMinRoe(e.target.value)}
            />
          </div>
          <div>
            <label className="text-[11px] font-medium text-muted-foreground">Max Debt/Eq</label>
            <Input
              type="number"
              step="0.1"
              placeholder="e.g., 0.5"
              value={maxDebt}
              onChange={(e) => setMaxDebt(e.target.value)}
            />
          </div>
          <div>
            <label className="text-[11px] font-medium text-muted-foreground">Min Rev Growth (%)</label>
            <Input
              type="number"
              placeholder="e.g., 12"
              value={minRevGrowth}
              onChange={(e) => setMinRevGrowth(e.target.value)}
            />
          </div>
          <div>
            <label className="text-[11px] font-medium text-muted-foreground">Market Cap</label>
            <select
              value={mcapCategory}
              onChange={(e) => setMcapCategory(e.target.value)}
              className="h-11 sm:h-10 w-full rounded-xl border border-border bg-background/70 px-3 text-base sm:text-sm"
            >
              <option value="All">All Caps</option>
              <option value="Large Cap">Large Cap</option>
              <option value="Mid Cap">Mid Cap</option>
              <option value="Small Cap">Small Cap</option>
            </select>
          </div>
          <div>
            <label className="text-[11px] font-medium text-muted-foreground">Sector</label>
            <select
              value={sector}
              onChange={(e) => setSector(e.target.value)}
              className="h-11 sm:h-10 w-full rounded-xl border border-border bg-background/70 px-3 text-base sm:text-sm"
            >
              <option value="All">All Sectors</option>
              {sectors.map((sec) => (
                <option key={sec} value={sec}>
                  {sec}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">
            Showing <strong className="text-foreground">{items.length}</strong> matching equities
          </span>
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={resetAll}>
              <RotateCcw className="h-3.5 w-3.5" /> Reset
            </Button>
            <Button size="sm" onClick={() => runScan()}>
              Apply Filters
            </Button>
          </div>
        </div>
      </Card>

      {/* Scanner Results Table / Mobile Cards */}
      <Card>
        {loading ? (
          <div className="h-64 animate-pulse rounded-xl bg-secondary/40" />
        ) : (
          <>
            <div className="space-y-3 md:hidden">
              {items.map((s) => (
                <Link
                  key={s.ticker}
                  href={`/analysis?ticker=${s.ticker}`}
                  className="block rounded-xl border border-border/80 bg-background/40 p-3.5 space-y-2.5 hover:border-sky-500/40 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-foreground">{s.ticker}</span>
                        <Badge tone={ratingTone(s.ai_rating)}>{s.ai_rating}</Badge>
                      </div>
                      <p className="text-xs text-muted-foreground truncate">{s.sector}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-mono font-bold">{formatINR(s.cmp)}</p>
                      <p
                        className={cn(
                          "font-mono text-xs font-semibold",
                          s.day_change_pct >= 0 ? "text-emerald-400" : "text-rose-400"
                        )}
                      >
                        {formatSignedPct(s.day_change_pct)}
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-4 gap-2 pt-2 border-t border-border/60 text-[11px] font-mono">
                    <div>
                      <span className="block font-sans text-muted-foreground">PE</span>
                      <span className="font-semibold">{s.pe_ratio.toFixed(1)}x</span>
                    </div>
                    <div>
                      <span className="block font-sans text-muted-foreground">ROE</span>
                      <span className="font-semibold">{s.roe.toFixed(1)}%</span>
                    </div>
                    <div>
                      <span className="block font-sans text-muted-foreground">D/E</span>
                      <span className="font-semibold">{s.debt_to_equity.toFixed(2)}</span>
                    </div>
                    <div className="text-right">
                      <span className="block font-sans text-muted-foreground">AI</span>
                      <span className="font-bold text-sky-600 dark:text-sky-400">{s.ai_score?.toFixed(1)}</span>
                    </div>
                  </div>
                  {s.lower_circuit !== undefined && s.upper_circuit !== undefined && (
                    <div className="flex items-center justify-between text-[11px] font-mono pt-1 text-muted-foreground">
                      <span>LC: <span className="text-rose-400">{formatINR(s.lower_circuit)}</span></span>
                      <span>UC: <span className="text-emerald-400">{formatINR(s.upper_circuit)}</span></span>
                    </div>
                  )}
                </Link>
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="pb-2.5">Ticker &amp; Sector</th>
                  <th className="pb-2.5 text-right">CMP</th>
                  <th className="pb-2.5 text-right">1D %</th>
                  <th className="pb-2.5 text-right">Lower Ckt</th>
                  <th className="pb-2.5 text-right">Upper Ckt</th>
                  <th className="pb-2.5 text-right">Market Cap</th>
                  <th className="pb-2.5 text-right">PE</th>
                  <th className="pb-2.5 text-right">ROE</th>
                  <th className="pb-2.5 text-right">D/E</th>
                  <th className="pb-2.5 text-right">AI Score</th>
                  <th className="pb-2.5 text-right">Verdict</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {items.map((s) => (
                  <tr key={s.ticker} className="hover:bg-secondary/35">
                    <td className="py-3">
                      <Link href={`/analysis?ticker=${s.ticker}`} className="font-bold hover:text-sky-600 dark:hover:text-sky-400">
                        {s.ticker}
                      </Link>
                      <p className="text-xs text-muted-foreground truncate max-w-[180px]">{s.sector}</p>
                    </td>
                    <td className="py-3 text-right font-mono font-semibold">{formatINR(s.cmp)}</td>
                    <td
                      className={cn(
                        "py-3 text-right font-mono text-xs font-semibold",
                        s.day_change_pct >= 0 ? "text-emerald-400" : "text-rose-400"
                      )}
                    >
                      {formatSignedPct(s.day_change_pct)}
                    </td>
                    <td className="py-3 text-right font-mono text-xs text-rose-400">
                      {s.lower_circuit !== undefined ? formatINR(s.lower_circuit) : "-"}
                    </td>
                    <td className="py-3 text-right font-mono text-xs text-emerald-400">
                      {s.upper_circuit !== undefined ? formatINR(s.upper_circuit) : "-"}
                    </td>
                    <td className="py-3 text-right font-mono text-xs">{formatCrores(s.market_cap_cr)}</td>
                    <td className="py-3 text-right font-mono text-xs">{s.pe_ratio.toFixed(1)}x</td>
                    <td className="py-3 text-right font-mono text-xs">{s.roe.toFixed(1)}%</td>
                    <td className="py-3 text-right font-mono text-xs">{s.debt_to_equity.toFixed(2)}</td>
                    <td className="py-3 text-right font-mono font-bold text-sky-600 dark:text-sky-400">
                      {s.ai_score?.toFixed(1)}
                    </td>
                    <td className="py-3 text-right">
                      <Badge tone={ratingTone(s.ai_rating)}>{s.ai_rating}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </Card>
    </div>
  );
}
