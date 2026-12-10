"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Calculator,
  ChevronRight,
  Landmark,
  Layers,
  PieChart,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { marketApi } from "@/lib/api";
import type { MutualFundDetail, MutualFundItem, MutualFundSearchItem } from "@/lib/types";
import { cn, formatINR, formatSignedPct } from "@/lib/utils";

type NavTimeframe = "3M" | "6M" | "1Y" | "3Y" | "5Y" | "ALL";

function riskTone(risk: string): string {
  const key = risk.toLowerCase();
  if (key === "low") return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30";
  if (key === "moderate") return "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30";
  if (key === "moderately high") return "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30";
  if (key === "high") return "bg-orange-500/15 text-orange-700 dark:text-orange-400 border-orange-500/30";
  return "bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30";
}

function fmtReturn(val: number | null | undefined): string {
  if (val === null || val === undefined) return "—";
  return `${val >= 0 ? "+" : ""}${val.toFixed(2)}%`;
}

export default function MutualFundsPage() {
  const [funds, setFunds] = useState<MutualFundItem[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [sourceLabel, setSourceLabel] = useState<string>("AMFI / MFAPI Live");
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [filterText, setFilterText] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Live 40,000+ AMFI search
  const [amfiQuery, setAmfiQuery] = useState<string>("");
  const [amfiResults, setAmfiResults] = useState<MutualFundSearchItem[]>([]);
  const [searchingAmfi, setSearchingAmfi] = useState<boolean>(false);
  const [showAmfiDropdown, setShowAmfiDropdown] = useState<boolean>(false);

  // Selected Fund Detail + NAV Chart
  const [selectedCode, setSelectedCode] = useState<number>(122639);
  const [detail, setDetail] = useState<MutualFundDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState<boolean>(false);
  const [timeframe, setTimeframe] = useState<NavTimeframe>("3Y");

  // Interactive SIP Calculator state
  const [sipMonthly, setSipMonthly] = useState<number>(10000);
  const [sipYears, setSipYears] = useState<number>(10);
  const [sipRate, setSipRate] = useState<number>(15);

  useEffect(() => {
    let active = true;
    async function loadFunds() {
      setLoading(true);
      setError(null);
      try {
        const res = await marketApi.listMutualFunds();
        if (!active) return;
        setFunds(res.items);
        setCategories(res.categories || []);
        setSourceLabel(res.source || "AMFI / MFAPI Live");
        if (res.items.length > 0 && !res.items.some((f) => f.scheme_code === selectedCode)) {
          setSelectedCode(res.items[0].scheme_code);
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Failed to load mutual funds");
      } finally {
        if (active) setLoading(false);
      }
    }
    loadFunds();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!selectedCode) return;
    let active = true;
    setLoadingDetail(true);
    marketApi
      .getMutualFundDetail(selectedCode)
      .then((res) => {
        if (!active) return;
        setDetail(res);
        const preferredRate = res.return_5y ?? res.return_3y ?? res.return_1y;
        if (preferredRate && preferredRate > 0) {
          setSipRate(Number(Math.min(30, Math.max(4, preferredRate)).toFixed(1)));
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to fetch fund NAV history");
      })
      .finally(() => {
        if (active) setLoadingDetail(false);
      });
    return () => {
      active = false;
    };
  }, [selectedCode]);

  useEffect(() => {
    const q = amfiQuery.trim();
    if (!showAmfiDropdown || q.length < 2) {
      setAmfiResults([]);
      setSearchingAmfi(false);
      return;
    }
    setSearchingAmfi(true);
    const timer = setTimeout(() => {
      marketApi
        .searchMutualFunds(q, 18)
        .then((res) => setAmfiResults(res.items))
        .catch(() => setAmfiResults([]))
        .finally(() => setSearchingAmfi(false));
    }, 250);
    return () => clearTimeout(timer);
  }, [amfiQuery, showAmfiDropdown]);

  async function handleRefreshAll() {
    setRefreshing(true);
    setError(null);
    try {
      const res = await marketApi.listMutualFunds(undefined, undefined, true);
      setFunds(res.items);
      setCategories(res.categories || []);
      setSourceLabel(res.source || "AMFI / MFAPI Live");
      const updatedDetail = await marketApi.getMutualFundDetail(selectedCode);
      setDetail(updatedDetail);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Refresh failed");
    } finally {
      setRefreshing(false);
    }
  }

  const visibleFunds = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return funds.filter((f) => {
      if (selectedCategory !== "All" && f.category.toLowerCase() !== selectedCategory.toLowerCase()) {
        return false;
      }
      if (!q) return true;
      return (
        f.short_name.toLowerCase().includes(q) ||
        f.scheme_name.toLowerCase().includes(q) ||
        f.fund_house.toLowerCase().includes(q) ||
        f.category.toLowerCase().includes(q)
      );
    });
  }, [funds, selectedCategory, filterText]);

  const chartSeries = useMemo(() => {
    const hist = detail?.nav_history || [];
    if (hist.length === 0) return [];
    if (timeframe === "ALL") return hist;
    const latestStr = hist[hist.length - 1].date;
    const latestDt = new Date(latestStr);
    const daysMap: Record<Exclude<NavTimeframe, "ALL">, number> = {
      "3M": 92,
      "6M": 183,
      "1Y": 366,
      "3Y": 1096,
      "5Y": 1827,
    };
    const cutoff = new Date(latestDt.getTime() - daysMap[timeframe] * 86400000);
    const filtered = hist.filter((p) => new Date(p.date) >= cutoff);
    return filtered.length >= 2 ? filtered : hist.slice(-12);
  }, [detail, timeframe]);

  const sipProjection = useMemo(() => {
    const months = Math.max(1, sipYears * 12);
    const monthlyRate = sipRate / 12 / 100;
    const invested = sipMonthly * months;
    const fv =
      monthlyRate > 0
        ? sipMonthly * ((Math.pow(1 + monthlyRate, months) - 1) / monthlyRate) * (1 + monthlyRate)
        : invested;
    const wealthGain = fv - invested;
    return {
      invested: Math.round(invested),
      futureValue: Math.round(fv),
      wealthGain: Math.round(wealthGain),
    };
  }, [sipMonthly, sipYears, sipRate]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
            <Sparkles className="h-3.5 w-3.5" />
            Live AMFI Direct-Growth NAVs · Trailing CAGRs · SIP Simulator
          </div>
          <h1 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight flex items-center gap-2">
            <Landmark className="h-6 w-6 text-indigo-600 dark:text-indigo-400" />
            Indian Mutual Funds Explorer
          </h1>
          <p className="text-sm text-muted-foreground">
            Compare top Direct-Growth funds or search 40,000+ AMFI schemes with live NAV charts, volatility, max drawdown, and SIP wealth modeling.
          </p>
          <p className="mt-1 text-xs font-mono text-indigo-700 dark:text-indigo-400">
            Source: {sourceLabel} · {funds.length} Curated Core Funds
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={handleRefreshAll} disabled={refreshing || loading} size="sm" variant="outline" className="gap-1.5">
            <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />
            {refreshing ? "Refreshing NAVs..." : "Refresh Live NAVs"}
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-400">
          {error}
        </div>
      )}

      {/* Search Any AMFI Scheme + Category Tabs */}
      <Card className="p-4 space-y-3">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div className="relative lg:col-span-7">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input
              value={amfiQuery}
              onFocus={() => setShowAmfiDropdown(true)}
              onBlur={() => setTimeout(() => setShowAmfiDropdown(false), 180)}
              onChange={(e) => {
                setAmfiQuery(e.target.value);
                setShowAmfiDropdown(true);
              }}
              placeholder="Search all 40,000+ AMFI schemes live (e.g. Quant Active, Axis Small Cap, Motilal Midcap...)"
              className="pl-9"
            />
            {showAmfiDropdown && amfiQuery.trim().length >= 2 && (
              <div className="absolute left-0 right-0 top-11 z-40 max-h-72 overflow-y-auto rounded-xl border border-border bg-card/95 backdrop-blur-xl shadow-2xl divide-y divide-border/60">
                {searchingAmfi ? (
                  <div className="px-3.5 py-3 text-xs text-muted-foreground">Searching AMFI universe...</div>
                ) : amfiResults.length === 0 ? (
                  <div className="px-3.5 py-3 text-xs text-muted-foreground">No matching AMFI mutual fund schemes found.</div>
                ) : (
                  amfiResults.map((item) => (
                    <button
                      key={item.scheme_code}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setSelectedCode(item.scheme_code);
                        setAmfiQuery("");
                        setShowAmfiDropdown(false);
                      }}
                      className="w-full px-3.5 py-2.5 text-left hover:bg-secondary/70 flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="font-medium text-foreground truncate">{item.scheme_name}</span>
                      <Badge className="font-mono text-[10px] shrink-0">#{item.scheme_code}</Badge>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          <div className="relative lg:col-span-5">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Quick-filter curated list by AMC or name..."
              className="pl-9"
            />
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1">
          {["All", ...categories].map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={cn(
                "whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
                selectedCategory === cat
                  ? "bg-indigo-600 text-white dark:bg-indigo-500 dark:text-slate-950"
                  : "bg-secondary text-muted-foreground hover:text-foreground"
              )}
            >
              {cat}
            </button>
          ))}
        </div>
      </Card>

      {/* Main Split: Curated Funds List + Selected Fund Analytics & SIP Calculator */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Fund Directory */}
        <div className="xl:col-span-7 space-y-3">
          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="glass-card h-28 rounded-2xl animate-pulse" />
              ))}
            </div>
          ) : visibleFunds.length === 0 ? (
            <Card className="p-8 text-center">
              <p className="text-sm font-semibold">No mutual funds match this filter.</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Try switching categories or searching the full AMFI universe above.
              </p>
            </Card>
          ) : (
            visibleFunds.map((fund) => {
              const isSelected = fund.scheme_code === selectedCode;
              return (
                <Card
                  key={fund.scheme_code}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedCode(fund.scheme_code)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedCode(fund.scheme_code);
                    }
                  }}
                  className={cn(
                    "p-4 cursor-pointer transition-all hover:border-indigo-500/50",
                    isSelected && "border-indigo-500/60 bg-indigo-500/5 shadow-lg"
                  )}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge className="text-[10px] font-semibold bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/25">
                          {fund.category}
                        </Badge>
                        <Badge tone={riskTone(fund.risk_level)} className="text-[10px]">
                          {fund.risk_level} Risk
                        </Badge>
                        {fund.expense_ratio !== null && fund.expense_ratio !== undefined && (
                          <span className="text-[11px] font-mono text-muted-foreground">
                            TER {fund.expense_ratio.toFixed(2)}%
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm sm:text-base font-bold text-foreground truncate">
                        {fund.short_name}
                      </h3>
                      <p className="text-xs text-muted-foreground truncate">
                        {fund.fund_house} · NAV {formatINR(fund.latest_nav, 2)}{" "}
                        <span
                          className={cn(
                            "font-mono font-semibold",
                            fund.day_change_pct >= 0
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-rose-600 dark:text-rose-400"
                          )}
                        >
                          ({formatSignedPct(fund.day_change_pct)})
                        </span>
                      </p>
                    </div>

                    <div className="grid grid-cols-3 gap-2.5 sm:gap-3 shrink-0 text-right">
                      <div className="rounded-lg border border-border bg-background/60 px-2.5 py-1.5">
                        <p className="text-[10px] text-muted-foreground">1Y Ret</p>
                        <p
                          className={cn(
                            "font-mono text-xs font-extrabold",
                            (fund.return_1y ?? 0) >= 0
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-rose-600 dark:text-rose-400"
                          )}
                        >
                          {fmtReturn(fund.return_1y)}
                        </p>
                      </div>
                      <div className="rounded-lg border border-border bg-background/60 px-2.5 py-1.5">
                        <p className="text-[10px] text-muted-foreground">3Y CAGR</p>
                        <p
                          className={cn(
                            "font-mono text-xs font-extrabold",
                            (fund.return_3y ?? 0) >= 0
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-rose-600 dark:text-rose-400"
                          )}
                        >
                          {fmtReturn(fund.return_3y)}
                        </p>
                      </div>
                      <div className="rounded-lg border border-border bg-background/60 px-2.5 py-1.5">
                        <p className="text-[10px] text-muted-foreground">5Y CAGR</p>
                        <p
                          className={cn(
                            "font-mono text-xs font-extrabold",
                            (fund.return_5y ?? 0) >= 0
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-rose-600 dark:text-rose-400"
                          )}
                        >
                          {fmtReturn(fund.return_5y)}
                        </p>
                      </div>
                    </div>
                  </div>
                </Card>
              );
            })
          )}
        </div>

        {/* Right: Deep Analytics, NAV Chart & Interactive SIP Calculator */}
        <div className="xl:col-span-5 space-y-5">
          <Card className="border-t-4 border-t-indigo-500 space-y-4">
            {loadingDetail && !detail ? (
              <div className="h-72 animate-pulse rounded-xl bg-secondary/40" />
            ) : detail ? (
              <>
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Badge className="font-mono text-[10px]">AMFI #{detail.scheme_code}</Badge>
                      <Badge tone={riskTone(detail.risk_level)} className="text-[10px]">
                        {detail.risk_level} Risk
                      </Badge>
                    </div>
                    <span className="text-[11px] font-mono text-muted-foreground">
                      As of {detail.latest_date}
                    </span>
                  </div>
                  <h2 className="text-lg font-extrabold leading-snug text-foreground">
                    {detail.scheme_name}
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {detail.fund_house} · {detail.category}
                  </p>
                </div>

                {/* Latest NAV & Risk Metrics */}
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="rounded-xl border border-border bg-background/65 p-3">
                    <p className="text-[11px] text-muted-foreground">Latest NAV</p>
                    <p className="mt-0.5 font-mono text-base font-extrabold text-foreground">
                      {formatINR(detail.latest_nav, 2)}
                    </p>
                    <p
                      className={cn(
                        "text-[11px] font-mono font-semibold",
                        detail.day_change_pct >= 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-rose-600 dark:text-rose-400"
                      )}
                    >
                      {formatSignedPct(detail.day_change_pct)} 1D
                    </p>
                  </div>
                  <div className="rounded-xl border border-border bg-background/65 p-3">
                    <p className="text-[11px] text-muted-foreground">Volatility (1Y)</p>
                    <p className="mt-0.5 font-mono text-base font-extrabold text-foreground">
                      {detail.volatility_pct.toFixed(1)}%
                    </p>
                    <p className="text-[10px] text-muted-foreground">Annualized</p>
                  </div>
                  <div className="rounded-xl border border-border bg-background/65 p-3">
                    <p className="text-[11px] text-muted-foreground">Max Drawdown</p>
                    <p className="mt-0.5 font-mono text-base font-extrabold text-rose-600 dark:text-rose-400">
                      -{detail.max_drawdown_pct.toFixed(1)}%
                    </p>
                    <p className="text-[10px] text-muted-foreground">3Y Peak-Trough</p>
                  </div>
                </div>

                {/* NAV Chart */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold">
                      <TrendingUp className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                      NAV Growth Trend
                    </span>
                    <div className="flex gap-1 rounded-lg border border-border bg-background/60 p-0.5">
                      {(["3M", "6M", "1Y", "3Y", "5Y", "ALL"] as const).map((tf) => (
                        <button
                          key={tf}
                          type="button"
                          onClick={() => setTimeframe(tf)}
                          className={cn(
                            "rounded-md px-2 py-0.5 text-[10px] font-mono font-semibold transition-colors",
                            timeframe === tf
                              ? "bg-indigo-600 text-white dark:bg-indigo-500"
                              : "text-muted-foreground hover:text-foreground"
                          )}
                        >
                          {tf}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="h-52 w-full rounded-xl border border-border bg-background/50 p-2">
                    {chartSeries.length >= 2 ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={chartSeries}>
                          <defs>
                            <linearGradient id="mfNavGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#6366f1" stopOpacity={0.35} />
                              <stop offset="95%" stopColor="#6366f1" stopOpacity={0.02} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                          <XAxis
                            dataKey="date"
                            tick={{ fontSize: 10, fill: "#94a3b8" }}
                            tickFormatter={(val) => String(val).slice(2, 7)}
                            minTickGap={28}
                          />
                          <YAxis
                            domain={["auto", "auto"]}
                            tick={{ fontSize: 10, fill: "#94a3b8" }}
                            width={48}
                            tickFormatter={(v) => `₹${Math.round(Number(v))}`}
                          />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: "rgba(15, 23, 42, 0.92)",
                              border: "1px solid rgba(99, 102, 241, 0.4)",
                              borderRadius: "10px",
                              fontSize: "12px",
                              color: "#f8fafc",
                            }}
                            formatter={(val) => [formatINR(Number(val), 2), "NAV"]}
                          />
                          <Area
                            type="monotone"
                            dataKey="nav"
                            stroke="#6366f1"
                            strokeWidth={2}
                            fill="url(#mfNavGrad)"
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    ) : (
                      <div className="h-full flex items-center justify-center text-xs text-muted-foreground">
                        NAV history unavailable for this timeframe.
                      </div>
                    )}
                  </div>
                </div>

                {/* Trailing Returns Grid */}
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center">
                  {[
                    { label: "1M", val: detail.return_1m },
                    { label: "3M", val: detail.return_3m },
                    { label: "6M", val: detail.return_6m },
                    { label: "1Y", val: detail.return_1y },
                    { label: "3Y", val: detail.return_3y },
                    { label: "5Y", val: detail.return_5y },
                  ].map((r) => (
                    <div key={r.label} className="rounded-lg border border-border bg-secondary/40 p-2">
                      <p className="text-[10px] text-muted-foreground font-semibold">{r.label}</p>
                      <p
                        className={cn(
                          "mt-0.5 font-mono text-xs font-bold",
                          r.val === null || r.val === undefined
                            ? "text-muted-foreground"
                            : r.val >= 0
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-rose-600 dark:text-rose-400"
                        )}
                      >
                        {fmtReturn(r.val)}
                      </p>
                    </div>
                  ))}
                </div>

                {/* Real 3Y Historical SIP Backtest */}
                {detail.sip_3y_sample && detail.sip_3y_sample.months > 0 && (
                  <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3.5 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                        <ShieldCheck className="h-4 w-4" />
                        Actual 3-Year ₹10,000/mo SIP Backtest
                      </span>
                      <Badge className="font-mono text-[10px]">{detail.sip_3y_sample.months} installments</Badge>
                    </div>
                    <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
                      <div>
                        <p className="text-[10px] text-muted-foreground">Total Invested</p>
                        <p className="font-mono font-bold">{formatINR(detail.sip_3y_sample.invested, 0)}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-muted-foreground">Current Value</p>
                        <p className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                          {formatINR(detail.sip_3y_sample.current_value, 0)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-muted-foreground">Absolute Gain</p>
                        <p className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                          +{detail.sip_3y_sample.abs_return_pct.toFixed(1)}%
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </>
            ) : null}
          </Card>

          {/* Interactive SIP Wealth Calculator */}
          <Card className="space-y-4">
            <CardHeader className="mb-0">
              <div className="flex items-center gap-2">
                <Calculator className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <CardTitle className="text-base">SIP Wealth Projection Calculator</CardTitle>
              </div>
              <PieChart className="h-4 w-4 text-muted-foreground" />
            </CardHeader>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="text-[11px] font-medium text-muted-foreground">Monthly SIP (₹)</label>
                <Input
                  type="number"
                  min={500}
                  step={500}
                  value={sipMonthly}
                  onChange={(e) => setSipMonthly(Math.max(500, Number(e.target.value) || 500))}
                  className="mt-1 font-mono text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-medium text-muted-foreground">Horizon (Yrs)</label>
                <Input
                  type="number"
                  min={1}
                  max={40}
                  value={sipYears}
                  onChange={(e) => setSipYears(Math.min(40, Math.max(1, Number(e.target.value) || 1)))}
                  className="mt-1 font-mono text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-medium text-muted-foreground">Exp. CAGR (%)</label>
                <Input
                  type="number"
                  min={1}
                  max={40}
                  step={0.5}
                  value={sipRate}
                  onChange={(e) => setSipRate(Math.min(40, Math.max(1, Number(e.target.value) || 1)))}
                  className="mt-1 font-mono text-xs"
                />
              </div>
            </div>

            <div className="rounded-xl border border-indigo-500/25 bg-indigo-500/5 p-3.5 grid grid-cols-3 gap-2 text-center">
              <div>
                <p className="text-[10px] text-muted-foreground">Invested</p>
                <p className="mt-0.5 font-mono text-xs sm:text-sm font-bold">
                  {formatINR(sipProjection.invested, 0)}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-muted-foreground">Est. Returns</p>
                <p className="mt-0.5 font-mono text-xs sm:text-sm font-bold text-emerald-600 dark:text-emerald-400">
                  +{formatINR(sipProjection.wealthGain, 0)}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-muted-foreground">Projected Corpus</p>
                <p className="mt-0.5 font-mono text-xs sm:text-sm font-extrabold text-indigo-600 dark:text-indigo-400">
                  {formatINR(sipProjection.futureValue, 0)}
                </p>
              </div>
            </div>

            <p className="text-[11px] text-muted-foreground flex items-center gap-1.5">
              <Layers className="h-3.5 w-3.5 shrink-0" />
              Pre-filled using selected fund&apos;s trailing CAGR; past mutual fund returns do not guarantee future performance.
              <ChevronRight className="h-3 w-3 ml-auto shrink-0" />
            </p>
          </Card>
        </div>
      </div>
    </div>
  );
}
