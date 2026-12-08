"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
} from "lucide-react";

import { SectorAllocationChart } from "@/components/charts/StockCharts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { marketApi } from "@/lib/api";
import type { PortfolioAnalysis } from "@/lib/types";
import { cn, formatINR, formatSignedPct, ratingTone } from "@/lib/utils";

const SAMPLE_CSV = `Ticker,Qty,BuyPrice
RELIANCE,20,1210
TCS,15,3550
INFY,25,1640
HAL,10,3820
HDFCBANK,30,1580
ITC,100,435`;

export default function PortfolioPage() {
  const [data, setData] = useState<PortfolioAnalysis | null>(null);
  const [csvText, setCsvText] = useState(SAMPLE_CSV);
  const [showCsvBox, setShowCsvBox] = useState(false);
  const [ticker, setTicker] = useState("");
  const [qty, setQty] = useState("");
  const [buyPrice, setBuyPrice] = useState("");
  const [loading, setLoading] = useState(true);
  const [analyzingCsv, setAnalyzingCsv] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadPortfolio() {
    setLoading(true);
    try {
      const res = await marketApi.getPortfolio();
      setData(res);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load portfolio");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadPortfolio();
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

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Portfolio Analyzer</h1>
          <p className="text-sm text-muted-foreground">
            Upload CSV (<code className="font-mono text-xs">Ticker,Qty,BuyPrice</code>) for P&amp;L,
            sector exposure, HHI diversification &amp; AI risk diagnostics.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={handleSyncPortfolio}
            disabled={syncing || analyzingCsv || loading}
          >
            <RefreshCw className={cn("h-3.5 w-3.5", syncing && "animate-spin")} />
            {syncing ? "Syncing Prices..." : "Sync Live Prices"}
          </Button>
          <label className="cursor-pointer">
            <input type="file" accept=".csv,.tsv,.txt,text/csv" className="hidden" onChange={handleFileSelect} />
            <span className="inline-flex h-9 items-center gap-2 rounded-xl border border-border bg-secondary px-3.5 text-xs font-semibold hover:bg-secondary/80">
              <Upload className="h-3.5 w-3.5" />
              {analyzingCsv ? "Importing..." : "Import .CSV File"}
            </span>
          </label>
          <Button variant="secondary" size="sm" onClick={() => setShowCsvBox((v) => !v)}>
            <FileSpreadsheet className="h-4 w-4" />
            {showCsvBox ? "Hide CSV Editor" : "Paste CSV"}
          </Button>
        </div>
      </div>

      {showCsvBox && (
        <Card className="border-emerald-500/30 space-y-3">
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
            className="w-full rounded-xl border border-border bg-background/70 p-3 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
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
          <p className="text-sm text-rose-400">{error}</p>
        </Card>
      )}

      {loading && <div className="glass-card h-80 rounded-2xl animate-pulse" />}

      {data && !loading && (
        <>
          {/* KPI Summary Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <Card>
              <p className="text-[11px] sm:text-xs text-muted-foreground">Current Value</p>
              <p className="mt-1.5 text-lg sm:text-2xl font-bold font-mono truncate">{formatINR(data.current_value)}</p>
              <p className="mt-1 text-[11px] sm:text-xs text-muted-foreground font-mono truncate">
                Invested: {formatINR(data.total_invested)}
              </p>
            </Card>
            <Card>
              <p className="text-[11px] sm:text-xs text-muted-foreground">Total P&amp;L</p>
              <p
                className={cn(
                  "mt-1.5 text-lg sm:text-2xl font-bold font-mono truncate",
                  data.total_pnl >= 0 ? "text-emerald-400" : "text-rose-400"
                )}
              >
                {formatINR(data.total_pnl)}
              </p>
              <p
                className={cn(
                  "mt-1 text-[11px] sm:text-xs font-mono font-semibold truncate",
                  data.total_pnl_pct >= 0 ? "text-emerald-400" : "text-rose-400"
                )}
              >
                {formatSignedPct(data.total_pnl_pct)} · Day {formatSignedPct(data.day_pnl_pct)}
              </p>
            </Card>
            <Card>
              <p className="text-[11px] sm:text-xs text-muted-foreground">Diversification</p>
              <p className="mt-1.5 text-lg sm:text-2xl font-bold font-mono text-blue-400">
                {data.diversification_score.toFixed(1)} / 100
              </p>
              <p className="mt-1 text-[11px] sm:text-xs text-muted-foreground">
                {data.holdings.length} stocks · {data.sector_allocation.length} sectors
              </p>
            </Card>
            <Card>
              <p className="text-[11px] sm:text-xs text-muted-foreground">Risk Score</p>
              <p className="mt-1.5 text-lg sm:text-2xl font-bold font-mono text-amber-400">
                {data.risk_score.toFixed(1)} / 100
              </p>
              <p className="mt-1 text-[11px] sm:text-xs font-semibold text-amber-400">{data.risk_level} Risk</p>
            </Card>
          </div>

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
                  <AlertTriangle className="h-4 w-4 text-amber-400" />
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
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400 mt-0.5" />
                    <span>{sug}</span>
                  </div>
                ))}
              </div>

              {/* Quick Add Holding Form */}
              <form onSubmit={handleAddHolding} className="pt-2 border-t border-border">
                <p className="text-xs font-semibold mb-2">Add / Average Holding</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <Input
                    placeholder="Ticker (TCS)"
                    value={ticker}
                    onChange={(e) => setTicker(e.target.value.toUpperCase())}
                    className="col-span-2 sm:col-span-1"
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
                    <Plus className="h-4 w-4" /> Add
                  </Button>
                </div>
              </form>
            </Card>
          </div>

          {/* Holdings Breakdown */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Holdings Breakdown</CardTitle>
            </CardHeader>

            {/* Mobile Card List */}
            <div className="space-y-3 md:hidden">
              {data.holdings.map((h) => (
                <div
                  key={h.ticker}
                  className="rounded-xl border border-border/80 bg-background/40 p-3.5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <Link href={`/analysis?ticker=${h.ticker}`} className="font-bold hover:text-emerald-400">
                          {h.ticker}
                        </Link>
                        <Badge tone={ratingTone(h.ai_rating)}>{h.ai_rating}</Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">{h.sector}</p>
                    </div>
                    <button
                      onClick={() => handleDelete(h.ticker)}
                      className="rounded-lg p-2 text-muted-foreground hover:bg-rose-500/15 hover:text-rose-400"
                      title={`Remove ${h.ticker}`}
                      aria-label={`Remove ${h.ticker}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <p className="text-muted-foreground">Current Value</p>
                      <p className="font-mono font-semibold">{formatINR(h.current_value)}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-muted-foreground">P&amp;L</p>
                      <p
                        className={cn(
                          "font-mono font-semibold",
                          h.pnl >= 0 ? "text-emerald-400" : "text-rose-400"
                        )}
                      >
                        {formatINR(h.pnl)} ({formatSignedPct(h.pnl_pct)})
                      </p>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-border/60 flex items-center justify-between text-[11px] font-mono text-muted-foreground">
                    <span>
                      Qty {h.quantity} · Avg {formatINR(h.buy_price)}
                    </span>
                    <span>
                      CMP {formatINR(h.cmp)} · {h.weight_pct.toFixed(1)}%
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="pb-2.5">Stock</th>
                    <th className="pb-2.5 text-right">Qty</th>
                    <th className="pb-2.5 text-right">Avg Buy</th>
                    <th className="pb-2.5 text-right">CMP</th>
                    <th className="pb-2.5 text-right">Current Value</th>
                    <th className="pb-2.5 text-right">P&amp;L</th>
                    <th className="pb-2.5 text-right">Weight</th>
                    <th className="pb-2.5 text-right">AI Rating</th>
                    <th className="pb-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {data.holdings.map((h) => (
                    <tr key={h.ticker} className="hover:bg-secondary/35">
                      <td className="py-3">
                        <Link href={`/analysis?ticker=${h.ticker}`} className="font-bold hover:text-emerald-400">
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
                      <td className="py-3 text-right font-mono font-semibold">{formatINR(h.current_value)}</td>
                      <td
                        className={cn(
                          "py-3 text-right font-mono font-semibold",
                          h.pnl >= 0 ? "text-emerald-400" : "text-rose-400"
                        )}
                      >
                        {formatINR(h.pnl)} ({formatSignedPct(h.pnl_pct)})
                      </td>
                      <td className="py-3 text-right font-mono">{h.weight_pct.toFixed(1)}%</td>
                      <td className="py-3 text-right">
                        <Badge tone={ratingTone(h.ai_rating)}>{h.ai_rating}</Badge>
                      </td>
                      <td className="py-3 text-right">
                        <button
                          onClick={() => handleDelete(h.ticker)}
                          className="rounded-lg p-1.5 text-muted-foreground hover:bg-rose-500/15 hover:text-rose-400"
                          title={`Remove ${h.ticker}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
