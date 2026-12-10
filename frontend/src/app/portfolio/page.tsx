"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Briefcase,
  CalendarRange,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  Mail,
  Newspaper,
  Plus,
  RefreshCw,
  Search,
  Send,
  TrendingDown,
  TrendingUp,
  Trash2,
  Upload,
} from "lucide-react";

import { MonthlyPnLChart, SectorAllocationChart } from "@/components/charts/StockCharts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { marketApi } from "@/lib/api";
import type { PortfolioAnalysis } from "@/lib/types";
import { cn, formatINR, formatSignedPct, ratingTone } from "@/lib/utils";
import { useAppStore } from "@/store/useAppStore";

const SAMPLE_CSV = `Ticker,Qty,BuyPrice
RELIANCE,20,1210
TCS,15,3550
INFY,25,1640
HAL,10,3820
HDFCBANK,30,1580
ITC,100,435`;

export default function PortfolioPage() {
  const { user } = useAppStore();
  const [data, setData] = useState<PortfolioAnalysis | null>(null);
  const [csvText, setCsvText] = useState(SAMPLE_CSV);
  const [showCsvBox, setShowCsvBox] = useState(false);
  const [ticker, setTicker] = useState("");
  const [qty, setQty] = useState("");
  const [buyPrice, setBuyPrice] = useState("");
  const [holdingSearch, setHoldingSearch] = useState("");
  const [holdingSort, setHoldingSort] = useState<"value" | "pnl" | "today" | "ai">("value");
  const [showAddForm, setShowAddForm] = useState(false);
  const [loading, setLoading] = useState(true);
  const [analyzingCsv, setAnalyzingCsv] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Portfolio & Watchlist Mail + News Alert state
  const [alertsEnabled, setAlertsEnabled] = useState(false);
  const [alertEmail, setAlertEmail] = useState("");
  const [alertTime, setAlertTime] = useState("15:45");
  const [savingAlerts, setSavingAlerts] = useState(false);
  const [sendingMail, setSendingMail] = useState(false);
  const [mailNotice, setMailNotice] = useState<string | null>(null);
  const [mailError, setMailError] = useState<string | null>(null);
  const [mailPreview, setMailPreview] = useState<string | null>(null);

  async function loadPortfolioAndAlerts() {
    setLoading(true);
    try {
      const [res, alertRes] = await Promise.all([
        marketApi.getPortfolio(),
        marketApi.getWatchlistAlerts().catch(() => null),
      ]);
      setData(res);
      if (alertRes) {
        setAlertsEnabled(alertRes.eod_alerts_enabled);
        setAlertEmail(
          alertRes.alert_email || (user?.email && user.email.includes("@") ? user.email : "")
        );
        setAlertTime(alertRes.alert_send_time_ist || "15:45");
      } else if (user?.email && user.email.includes("@")) {
        setAlertEmail(user.email);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load portfolio");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadPortfolioAndAlerts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleCsvUpload(text: string) {
    setError(null);
    setAnalyzingCsv(true);
    try {
      const res = await marketApi.uploadPortfolioCsv(text);
      setData(res);
      setShowCsvBox(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid CSV format");
    } finally {
      setAnalyzingCsv(false);
    }
  }

  async function handleSyncPortfolio() {
    setError(null);
    setSyncing(true);
    try {
      const res = await marketApi.syncPortfolio();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to refresh portfolio prices");
    } finally {
      setSyncing(false);
    }
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    e.target.value = "";
    setCsvText(text);
    await handleCsvUpload(text);
  }

  async function handleAddHolding(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await marketApi.addHolding(ticker, Number(qty), Number(buyPrice));
      setData(res);
      setTicker("");
      setQty("");
      setBuyPrice("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add holding");
    }
  }

  async function handleDelete(sym: string) {
    try {
      const res = await marketApi.deleteHolding(sym);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove holding");
    }
  }

  async function handleSaveAlerts(e: React.FormEvent) {
    e.preventDefault();
    setSavingAlerts(true);
    setMailError(null);
    setMailNotice(null);
    try {
      const res = await marketApi.updateWatchlistAlerts({
        eod_alerts_enabled: alertsEnabled,
        alert_email: alertEmail.trim(),
        alert_send_time_ist: alertTime,
      });
      setAlertsEnabled(res.eod_alerts_enabled);
      setAlertEmail(res.alert_email);
      setAlertTime(res.alert_send_time_ist);
      setMailNotice(
        res.eod_alerts_enabled
          ? `Daily Portfolio, Watchlist & News mail alerts enabled for ${res.alert_email} at ${res.alert_send_time_ist} IST.`
          : "Daily mail alerts paused."
      );
    } catch (err) {
      setMailError(err instanceof Error ? err.message : "Failed to save mail alert settings");
    } finally {
      setSavingAlerts(false);
    }
  }

  async function handleSendPortfolioMailNow() {
    setSendingMail(true);
    setMailError(null);
    setMailNotice(null);
    setMailPreview(null);
    try {
      const res = await marketApi.sendPortfolioAlertNow(alertEmail.trim() || undefined);
      setMailPreview(res.preview_text);
      setMailNotice(
        res.delivery === "smtp"
          ? `Portfolio, Watchlist & Stock News alert mailed to ${res.recipient_email} (${res.news_count} news alerts).`
          : `Portfolio & Stock News alert generated in dev preview for ${res.recipient_email}.`
      );
    } catch (err) {
      setMailError(err instanceof Error ? err.message : "Failed to send portfolio & news alert");
    } finally {
      setSendingMail(false);
    }
  }

  const monthlyList = data?.monthly_pnl || [];
  const newsAlerts = data?.news_alerts || [];
  const filteredHoldings = [...(data?.holdings || [])]
    .filter((h) => {
      const q = holdingSearch.trim().toLowerCase();
      if (!q) return true;
      return (
        h.ticker.toLowerCase().includes(q) ||
        h.name.toLowerCase().includes(q) ||
        h.sector.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      if (holdingSort === "pnl") return b.pnl_pct - a.pnl_pct;
      if (holdingSort === "today") return (b.day_pnl_pct ?? 0) - (a.day_pnl_pct ?? 0);
      if (holdingSort === "ai") return b.ai_score - a.ai_score;
      return b.current_value - a.current_value;
    });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-sky-500/30 bg-sky-500/10 px-3 py-1 text-xs font-semibold text-sky-700 dark:text-sky-300">
            <Briefcase className="h-3.5 w-3.5" />
            Portfolio P&amp;L · Month-Wise Analytics · Stock News &amp; Mail Alerts
          </div>
          <h1 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight">Portfolio Analyzer</h1>
          <p className="text-sm text-muted-foreground">
            Track Today&apos;s Gain/Loss, Total P&amp;L, Month-wise profit &amp; loss, sector exposure,
            and live news alerts on your portfolio &amp; watchlist stocks.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 w-full lg:w-auto">
          <Button
            variant="secondary"
            size="sm"
            onClick={handleSyncPortfolio}
            disabled={syncing || analyzingCsv || loading}
            className="col-span-2 sm:col-span-1 h-10 sm:h-9"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", syncing && "animate-spin")} />
            {syncing ? "Syncing Prices..." : "Sync Live Prices"}
          </Button>
          <label className="cursor-pointer block">
            <input type="file" accept=".csv,.tsv,.txt,text/csv" className="hidden" onChange={handleFileSelect} />
            <span className="inline-flex h-10 sm:h-9 w-full sm:w-auto justify-center items-center gap-2 rounded-xl border border-border bg-secondary px-3.5 text-xs font-semibold hover:bg-secondary/80 transition-colors">
              <Upload className="h-3.5 w-3.5" />
              {analyzingCsv ? "Importing..." : "Import .CSV"}
            </span>
          </label>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setShowCsvBox((v) => !v)}
            className="h-10 sm:h-9 w-full sm:w-auto"
          >
            <FileSpreadsheet className="h-4 w-4" />
            {showCsvBox ? "Hide CSV" : "Paste CSV"}
          </Button>
        </div>
      </div>

      {showCsvBox && (
        <Card className="border-sky-500/30 space-y-3">
          <CardHeader className="mb-0">
            <CardTitle className="text-sm">Paste CSV (Ticker,Qty,BuyPrice)</CardTitle>
            <Button variant="ghost" size="sm" onClick={() => setCsvText(SAMPLE_CSV)}>
              Load Sample CSV
            </Button>
          </CardHeader>
          <textarea
            rows={6}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            className="w-full rounded-xl border border-border bg-background/70 p-3 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-sky-500/40"
          />
          <div className="flex justify-end">
            <Button size="sm" disabled={analyzingCsv} onClick={() => handleCsvUpload(csvText)}>
              {analyzingCsv ? "Resolving Live Quotes & Analyzing..." : "Analyze & Save Portfolio"}
            </Button>
          </div>
        </Card>
      )}

      {error && (
        <Card className="border-rose-500/30">
          <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>
        </Card>
      )}

      {loading && <div className="glass-card h-80 rounded-2xl animate-pulse" />}

      {data && !loading && (
        <>
          {/* Polished Responsive KPI Summary: Full Invested + Current Value Card, Today/Total P&L, Diversification, Risk */}
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-3 sm:gap-4">
            <Card className="col-span-2 lg:col-span-2 p-3.5 sm:p-5 border-sky-500/30 bg-gradient-to-br from-sky-500/10 via-card to-blue-500/5">
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <span className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-sky-700 dark:text-sky-300">
                  Portfolio Valuation
                </span>
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-mono font-bold",
                    data.total_pnl >= 0
                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                      : "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                  )}
                >
                  {formatSignedPct(data.total_pnl_pct)}
                </span>
              </div>
              <div className="grid grid-cols-1 min-[340px]:grid-cols-2 gap-3 pt-1 border-t border-border/60">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-muted-foreground">Total Invested</p>
                  <p className="mt-1 text-[15px] sm:text-lg font-extrabold font-mono tabular-nums leading-tight text-foreground break-words">
                    {formatINR(data.total_invested)}
                  </p>
                </div>
                <div className="min-w-0 min-[340px]:border-l min-[340px]:border-border/60 min-[340px]:pl-3">
                  <p className="text-[11px] font-medium text-muted-foreground">Current Value</p>
                  <p className="mt-1 text-[15px] sm:text-lg font-extrabold font-mono tabular-nums leading-tight text-sky-700 dark:text-sky-300 break-words">
                    {formatINR(data.current_value)}
                  </p>
                </div>
              </div>
            </Card>

            <Card
              className={cn(
                "p-3.5 sm:p-5",
                data.day_pnl >= 0 ? "border-emerald-500/25" : "border-rose-500/25"
              )}
            >
              <p className="text-[11px] sm:text-xs font-medium text-muted-foreground flex items-center gap-1">
                {data.day_pnl >= 0 ? (
                  <TrendingUp className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <TrendingDown className="h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
                )}
                <span>Today&apos;s P&amp;L</span>
              </p>
              <p
                className={cn(
                  "mt-1.5 text-[15px] sm:text-lg font-extrabold font-mono tabular-nums leading-tight break-words",
                  data.day_pnl >= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                )}
              >
                {data.day_pnl >= 0 ? "+" : ""}
                {formatINR(data.day_pnl)}
              </p>
              <p
                className={cn(
                  "mt-1 text-[11px] font-mono font-bold",
                  data.day_pnl_pct >= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                )}
              >
                {formatSignedPct(data.day_pnl_pct)} today
              </p>
            </Card>

            <Card
              className={cn(
                "p-3.5 sm:p-5",
                data.total_pnl >= 0 ? "border-emerald-500/25" : "border-rose-500/25"
              )}
            >
              <p className="text-[11px] sm:text-xs font-medium text-muted-foreground">Total Gain / Loss</p>
              <p
                className={cn(
                  "mt-1.5 text-[15px] sm:text-lg font-extrabold font-mono tabular-nums leading-tight break-words",
                  data.total_pnl >= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                )}
              >
                {data.total_pnl >= 0 ? "+" : ""}
                {formatINR(data.total_pnl)}
              </p>
              <p
                className={cn(
                  "mt-1 text-[11px] font-mono font-bold",
                  data.total_pnl_pct >= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                )}
              >
                {formatSignedPct(data.total_pnl_pct)} overall
              </p>
            </Card>

            <Card className="p-3.5 sm:p-5">
              <p className="text-[11px] sm:text-xs font-medium text-muted-foreground">Diversification</p>
              <p className="mt-1.5 text-base sm:text-lg font-extrabold font-mono tabular-nums text-blue-600 dark:text-blue-400">
                {data.diversification_score.toFixed(1)} / 100
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {data.holdings.length} stocks · {data.sector_allocation.length} sectors
              </p>
            </Card>

            <Card className="p-3.5 sm:p-5">
              <p className="text-[11px] sm:text-xs font-medium text-muted-foreground">Portfolio Risk</p>
              <p className="mt-1.5 text-base sm:text-lg font-extrabold font-mono tabular-nums text-amber-600 dark:text-amber-400">
                {data.risk_score.toFixed(1)} / 100
              </p>
              <p className="mt-1 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                {data.risk_level} Risk
              </p>
            </Card>
          </div>

          {/* Holdings Breakdown — First Class Mobile & Desktop Section */}
          <Card className="border-sky-500/25 p-3.5 sm:p-5 space-y-4">
            <CardHeader className="mb-0 flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <Briefcase className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <CardTitle className="text-base">
                  Holdings Breakdown ({filteredHoldings.length}/{data.holdings.length})
                </CardTitle>
              </div>
              <Button
                type="button"
                size="sm"
                variant={showAddForm ? "outline" : "default"}
                onClick={() => setShowAddForm((v) => !v)}
              >
                <Plus className="h-3.5 w-3.5" />
                {showAddForm ? "Close Form" : "Add Holding"}
              </Button>
            </CardHeader>

            {showAddForm && (
              <form
                onSubmit={handleAddHolding}
                className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-3 space-y-2.5"
              >
                <p className="text-xs font-semibold text-foreground">
                  Add New Stock or Average Existing Holding
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <Input
                    placeholder="Ticker (TCS)"
                    value={ticker}
                    onChange={(e) => setTicker(e.target.value.toUpperCase())}
                    className="col-span-2 sm:col-span-1 font-mono uppercase"
                    required
                  />
                  <Input
                    type="number"
                    step="any"
                    placeholder="Qty"
                    value={qty}
                    onChange={(e) => setQty(e.target.value)}
                    required
                  />
                  <Input
                    type="number"
                    step="any"
                    placeholder="Buy ₹"
                    value={buyPrice}
                    onChange={(e) => setBuyPrice(e.target.value)}
                    required
                  />
                  <Button type="submit" size="md" className="col-span-2 sm:col-span-1">
                    <Plus className="h-4 w-4" /> Save
                  </Button>
                </div>
              </form>
            )}

            {/* Mobile/Desktop Search + Sort Bar */}
            {data.holdings.length > 0 && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="relative flex-1 max-w-sm">
                  <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="Filter holdings by ticker, company, sector..."
                    value={holdingSearch}
                    onChange={(e) => setHoldingSearch(e.target.value)}
                    className="pl-9"
                  />
                </div>
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  {(
                    [
                      { key: "value", label: "By Value" },
                      { key: "today", label: "Today %" },
                      { key: "pnl", label: "Total P&L %" },
                      { key: "ai", label: "AI Score" },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setHoldingSort(tab.key)}
                      className={cn(
                        "shrink-0 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors",
                        holdingSort === tab.key
                          ? "border-sky-500/40 bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950"
                          : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {filteredHoldings.length === 0 ? (
              <div className="rounded-xl border border-dashed border-sky-500/35 bg-background/50 p-5 text-center space-y-2">
                <p className="text-sm font-semibold text-foreground">
                  {data.holdings.length === 0
                    ? "Your portfolio is empty"
                    : `No holdings matched "${holdingSearch}"`}
                </p>
                <p className="text-xs text-muted-foreground">
                  {data.holdings.length === 0
                    ? "Tap Add Holding above or import a CSV (Ticker,Qty,BuyPrice) to view complete live P&L and risk analytics."
                    : "Clear the search filter to see all your portfolio positions."}
                </p>
              </div>
            ) : (
              <>
                {/* Complete Mobile Holding Cards */}
                <div className="space-y-3 md:hidden">
                  {filteredHoldings.map((h) => {
                    const dayPnl = h.day_pnl ?? 0;
                    const dayPct = h.day_pnl_pct ?? 0;
                    return (
                      <div
                        key={h.ticker}
                        className="rounded-2xl border border-sky-500/20 bg-background/70 p-3.5 space-y-3 shadow-sm"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Link
                                href={`/analysis?ticker=${h.ticker}`}
                                className="text-base font-extrabold text-foreground hover:text-sky-600 dark:hover:text-sky-400"
                              >
                                {h.ticker}
                              </Link>
                              <Badge tone={ratingTone(h.ai_rating)} className="text-[10px]">
                                {h.ai_rating}
                              </Badge>
                              <span className="rounded-md bg-sky-500/10 px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-700 dark:text-sky-300">
                                AI {h.ai_score.toFixed(0)}
                              </span>
                            </div>
                            <p className="mt-0.5 text-xs font-medium text-foreground/85 truncate">
                              {h.name !== h.ticker ? `${h.name} · ` : ""}
                              <span className="text-muted-foreground">{h.sector}</span>
                            </p>
                          </div>
                          <button
                            onClick={() => handleDelete(h.ticker)}
                            className="shrink-0 rounded-lg border border-border/70 p-2 text-muted-foreground hover:border-rose-500/40 hover:bg-rose-500/15 hover:text-rose-600 dark:hover:text-rose-400"
                            title={`Remove ${h.ticker}`}
                            aria-label={`Remove ${h.ticker}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>

                        {/* Spacious Mobile Metric Grid — Full Invested & Current Value Visibility */}
                        <div className="space-y-2 text-xs">
                          <div className="grid grid-cols-2 gap-2 rounded-xl border border-sky-500/20 bg-sky-500/5 p-2.5">
                            <div className="min-w-0">
                              <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                                Invested
                              </p>
                              <p className="mt-0.5 font-mono text-[13px] font-bold tabular-nums text-foreground break-words">
                                {formatINR(h.invested_value)}
                              </p>
                            </div>
                            <div className="min-w-0 border-l border-border/60 pl-2.5">
                              <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                                Current Value
                              </p>
                              <p className="mt-0.5 font-mono text-[13px] font-bold tabular-nums text-sky-700 dark:text-sky-300 break-words">
                                {formatINR(h.current_value)}
                              </p>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <div className="rounded-xl border border-border/70 bg-card/70 p-2.5 min-w-0">
                              <p className="text-[11px] text-muted-foreground">Total P&amp;L</p>
                              <p
                                className={cn(
                                  "mt-0.5 font-mono text-[13px] font-bold tabular-nums break-words",
                                  h.pnl >= 0
                                    ? "text-emerald-600 dark:text-emerald-400"
                                    : "text-rose-600 dark:text-rose-400"
                                )}
                              >
                                {h.pnl >= 0 ? "+" : ""}
                                {formatINR(h.pnl)}
                              </p>
                              <p
                                className={cn(
                                  "text-[10px] font-mono font-semibold",
                                  h.pnl_pct >= 0
                                    ? "text-emerald-600 dark:text-emerald-400"
                                    : "text-rose-600 dark:text-rose-400"
                                )}
                              >
                                {formatSignedPct(h.pnl_pct)} overall
                              </p>
                            </div>

                            <div className="rounded-xl border border-border/70 bg-card/70 p-2.5 min-w-0">
                              <p className="text-[11px] text-muted-foreground">Today&apos;s P&amp;L</p>
                              <p
                                className={cn(
                                  "mt-0.5 font-mono text-[13px] font-bold tabular-nums break-words",
                                  dayPnl >= 0
                                    ? "text-emerald-600 dark:text-emerald-400"
                                    : "text-rose-600 dark:text-rose-400"
                                )}
                              >
                                {dayPnl >= 0 ? "+" : ""}
                                {formatINR(dayPnl)}
                              </p>
                              <p
                                className={cn(
                                  "text-[10px] font-mono font-semibold",
                                  dayPct >= 0
                                    ? "text-emerald-600 dark:text-emerald-400"
                                    : "text-rose-600 dark:text-rose-400"
                                )}
                              >
                                {formatSignedPct(dayPct)} today
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/60 bg-card/50 px-2.5 py-2 text-[11px]">
                            <span className="font-mono text-muted-foreground">
                              Qty: <strong className="text-foreground">{h.quantity}</strong>
                            </span>
                            <span className="font-mono text-muted-foreground">
                              Avg: <strong className="text-foreground">{formatINR(h.buy_price)}</strong>
                            </span>
                            <span className="font-mono text-muted-foreground">
                              CMP: <strong className="text-foreground">{formatINR(h.cmp)}</strong>
                            </span>
                          </div>
                        </div>

                        {/* Weight Bar & Deep Analysis Action */}
                        <div className="pt-1 space-y-1.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-mono text-muted-foreground">
                              Weight {h.weight_pct.toFixed(1)}% · Risk {h.risk_score.toFixed(0)}/100
                            </span>
                            <Link
                              href={`/analysis?ticker=${encodeURIComponent(h.ticker)}`}
                              className="inline-flex items-center gap-0.5 font-semibold text-sky-600 dark:text-sky-400 hover:underline"
                            >
                              Full Analysis <ArrowUpRight className="h-3.5 w-3.5" />
                            </Link>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-secondary overflow-hidden">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-sky-500 to-blue-600"
                              style={{ width: `${Math.min(100, Math.max(4, h.weight_pct))}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border text-left text-xs text-muted-foreground">
                        <th className="pb-2.5">Stock</th>
                        <th className="pb-2.5 text-right">Qty</th>
                        <th className="pb-2.5 text-right">Avg Buy</th>
                        <th className="pb-2.5 text-right">CMP</th>
                        <th className="pb-2.5 text-right">Today&apos;s P&amp;L</th>
                        <th className="pb-2.5 text-right">Total P&amp;L</th>
                        <th className="pb-2.5 text-right">Value</th>
                        <th className="pb-2.5 text-right">Weight</th>
                        <th className="pb-2.5 text-right">AI Rating</th>
                        <th className="pb-2.5 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {filteredHoldings.map((h) => {
                        const dayPnl = h.day_pnl ?? 0;
                        const dayPct = h.day_pnl_pct ?? 0;
                        return (
                          <tr key={h.ticker} className="hover:bg-secondary/35">
                            <td className="py-3">
                              <Link
                                href={`/analysis?ticker=${h.ticker}`}
                                className="font-bold hover:text-sky-600 dark:hover:text-sky-400"
                              >
                                {h.ticker}
                              </Link>
                              <p className="text-xs text-muted-foreground">
                                {h.name !== h.ticker ? `${h.name} · ` : ""}
                                {h.sector}
                              </p>
                            </td>
                            <td className="py-3 text-right font-mono">{h.quantity}</td>
                            <td className="py-3 text-right font-mono">{formatINR(h.buy_price)}</td>
                            <td className="py-3 text-right font-mono">{formatINR(h.cmp)}</td>
                            <td
                              className={cn(
                                "py-3 text-right font-mono text-xs font-semibold",
                                dayPnl >= 0
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-rose-600 dark:text-rose-400"
                              )}
                            >
                              {dayPnl >= 0 ? "+" : ""}
                              {formatINR(dayPnl, 0)} ({formatSignedPct(dayPct)})
                            </td>
                            <td
                              className={cn(
                                "py-3 text-right font-mono text-xs font-semibold",
                                h.pnl >= 0
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-rose-600 dark:text-rose-400"
                              )}
                            >
                              {h.pnl >= 0 ? "+" : ""}
                              {formatINR(h.pnl, 0)} ({formatSignedPct(h.pnl_pct)})
                            </td>
                            <td className="py-3 text-right font-mono font-semibold">
                              {formatINR(h.current_value)}
                            </td>
                            <td className="py-3 text-right font-mono">{h.weight_pct.toFixed(1)}%</td>
                            <td className="py-3 text-right">
                              <Badge tone={ratingTone(h.ai_rating)}>{h.ai_rating}</Badge>
                            </td>
                            <td className="py-3 text-right">
                              <button
                                onClick={() => handleDelete(h.ticker)}
                                className="rounded-lg p-1.5 text-muted-foreground hover:bg-rose-500/15 hover:text-rose-600 dark:hover:text-rose-400"
                                title={`Remove ${h.ticker}`}
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Card>

          {/* Month-wise Profit & Loss Chart + Breakdown */}
          {monthlyList.length > 0 && (
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
              <Card className="xl:col-span-2">
                <CardHeader>
                  <div className="flex items-center gap-2">
                    <CalendarRange className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                    <CardTitle className="text-base">Month-wise Profit &amp; Loss</CardTitle>
                  </div>
                  <Badge className="font-mono text-[11px]">12-Month Trajectory</Badge>
                </CardHeader>
                <MonthlyPnLChart data={monthlyList} />
              </Card>

              <Card className="space-y-3">
                <CardHeader className="mb-0">
                  <CardTitle className="text-base">Monthly P&amp;L Ledger</CardTitle>
                </CardHeader>
                <div className="max-h-[260px] overflow-y-auto divide-y divide-border/60 pr-1">
                  {[...monthlyList].reverse().map((m) => {
                    const pos = m.net_pnl >= 0;
                    return (
                      <div key={m.month} className="py-2 flex items-center justify-between text-xs">
                        <div>
                          <p className="font-semibold text-foreground">{m.month}</p>
                          <p className="text-[11px] font-mono text-muted-foreground">
                            Val: {formatINR(m.portfolio_value, 0)}
                          </p>
                        </div>
                        <span
                          className={cn(
                            "rounded-lg px-2.5 py-1 font-mono font-bold",
                            pos
                              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                              : "bg-rose-500/15 text-rose-700 dark:text-rose-400"
                          )}
                        >
                          {pos ? "+" : ""}
                          {formatINR(m.net_pnl, 0)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </Card>
            </div>
          )}

          {/* Sector Chart & Overexposure / AI Suggestions */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Sector Allocation</CardTitle>
              </CardHeader>
              {data.sector_allocation.length > 0 ? (
                <SectorAllocationChart data={data.sector_allocation} />
              ) : (
                <p className="text-sm text-muted-foreground">No holdings to visualize.</p>
              )}
            </Card>

            <Card className="space-y-4">
              <div>
                <CardTitle className="text-base flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                  Overexposure Analysis &amp; AI Suggestions
                </CardTitle>
              </div>

              {data.overexposure_alerts.length > 0 && (
                <div className="space-y-2">
                  {data.overexposure_alerts.map((alert, i) => (
                    <div
                      key={i}
                      className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-300"
                    >
                      {alert}
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-2">
                {data.suggestions.map((sug, i) => (
                  <div
                    key={i}
                    className="flex items-start gap-2.5 rounded-xl border border-border bg-secondary/40 p-3 text-xs"
                  >
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400 mt-0.5" />
                    <span>{sug}</span>
                  </div>
                ))}
              </div>

            </Card>
          </div>

          {/* Portfolio & Watchlist Mail Alerts + Live Stock News Alerts */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            <Card className="border-sky-500/25 space-y-4">
              <CardHeader className="mb-0 flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <Bell className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                  <CardTitle className="text-base">
                    Portfolio, Watchlist &amp; News Mail Alerts
                  </CardTitle>
                </div>
                <Badge
                  tone={
                    alertsEnabled
                      ? "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30"
                      : undefined
                  }
                >
                  {alertsEnabled ? "Auto Alerts Active" : "Paused"}
                </Badge>
              </CardHeader>

              <p className="text-xs text-muted-foreground">
                Receive colorful email digests covering Portfolio Today/Total P&amp;L, Watchlist
                movers, and breaking news on stocks in your Portfolio &amp; Watchlist.
              </p>

              <form onSubmit={handleSaveAlerts} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                  <div className="sm:col-span-7">
                    <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                      Alert Email
                    </label>
                    <div className="relative">
                      <Mail className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                      <Input
                        type="email"
                        placeholder="you@domain.com"
                        value={alertEmail}
                        onChange={(e) => setAlertEmail(e.target.value)}
                        className="pl-9"
                      />
                    </div>
                  </div>
                  <div className="sm:col-span-5">
                    <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                      Daily Send Time (IST)
                    </label>
                    <div className="relative">
                      <Clock className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                      <select
                        aria-label="Portfolio alert send time"
                        value={alertTime}
                        onChange={(e) => setAlertTime(e.target.value)}
                        className="h-11 sm:h-10 w-full rounded-xl border border-border bg-background/70 pl-9 pr-3 text-base sm:text-sm"
                      >
                        <option value="15:35">15:35 IST (Market Close)</option>
                        <option value="15:45">15:45 IST (EOD Default)</option>
                        <option value="18:00">18:00 IST (Evening)</option>
                      </select>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={alertsEnabled}
                      onChange={(e) => setAlertsEnabled(e.target.checked)}
                      className="h-4 w-4 accent-sky-500"
                    />
                    Enable Automatic Daily EOD Mail Alerts
                  </label>
                  <div className="grid grid-cols-1 sm:flex sm:flex-wrap gap-2">
                    <Button type="submit" variant="secondary" size="sm" disabled={savingAlerts} className="w-full sm:w-auto">
                      {savingAlerts ? "Saving..." : "Save Settings"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={sendingMail}
                      onClick={handleSendPortfolioMailNow}
                      className="w-full sm:w-auto"
                    >
                      <Send className="h-3.5 w-3.5" />
                      {sendingMail ? "Sending..." : "Send Portfolio & News Mail"}
                    </Button>
                  </div>
                </div>
              </form>

              {mailError && (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-400">
                  {mailError}
                </div>
              )}
              {mailNotice && (
                <div className="flex items-start gap-2 rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs text-sky-800 dark:text-sky-300">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400 mt-0.5" />
                  <span>{mailNotice}</span>
                </div>
              )}
              {mailPreview && (
                <pre className="max-h-48 overflow-y-auto rounded-xl border border-border bg-background/70 p-3 text-[11px] font-mono whitespace-pre-wrap text-foreground">
                  {mailPreview}
                </pre>
              )}
            </Card>

            <Card className="space-y-3">
              <CardHeader className="mb-0">
                <div className="flex items-center gap-2">
                  <Newspaper className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                  <CardTitle className="text-base">
                    News Alerts: Portfolio &amp; Watchlist Stocks
                  </CardTitle>
                </div>
                <Badge className="font-mono text-[11px]">{newsAlerts.length} Alerts</Badge>
              </CardHeader>

              <div className="max-h-[320px] overflow-y-auto space-y-2.5 pr-1">
                {newsAlerts.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No matching news alerts yet. Sync market data on the Dashboard to fetch today&apos;s RSS news.
                  </p>
                ) : (
                  newsAlerts.map((n) => (
                    <div
                      key={n.id}
                      className="rounded-xl border border-border/80 bg-background/50 p-3 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge tone={ratingTone(n.sentiment)} className="text-[10px]">
                            {n.sentiment}
                          </Badge>
                          {n.matched_scope && (
                            <Badge className="text-[10px] bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/25">
                              {n.matched_scope}
                            </Badge>
                          )}
                          {(n.matched_tickers || []).map((t) => (
                            <Link
                              key={t}
                              href={`/analysis?ticker=${encodeURIComponent(t)}`}
                              className="rounded border border-border bg-secondary/70 px-1.5 py-0.5 text-[10px] font-mono font-bold hover:border-sky-500/50"
                            >
                              {t}
                            </Link>
                          ))}
                        </div>
                        <span className="text-[10px] text-muted-foreground">{n.source}</span>
                      </div>
                      <a
                        href={n.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block text-xs font-bold text-foreground hover:text-sky-600 dark:hover:text-sky-400"
                      >
                        {n.title}
                      </a>
                      <p className="text-[11px] text-muted-foreground line-clamp-2">{n.ai_summary}</p>
                    </div>
                  ))
                )}
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
