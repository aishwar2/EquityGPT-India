"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Filter, RotateCcw, Sparkles } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { marketApi } from "@/lib/api";
import type { StockItem } from "@/lib/types";
import { cn, formatCrores, formatINR, formatSignedPct, ratingTone } from "@/lib/utils";

const PRESETS = [
  { key: "", label: "All Stocks" },
  { key: "growth", label: "Top Growth Stocks" },
  { key: "value", label: "Value Stocks" },
  { key: "momentum", label: "Momentum Stocks" },
  { key: "dividend", label: "Dividend Stocks" },
];

export default function MarketScannerPage() {
  const [preset, setPreset] = useState("");
  const [maxPe, setMaxPe] = useState("");
  const [minRoe, setMinRoe] = useState("");
  const [maxDebt, setMaxDebt] = useState("");
  const [minRevGrowth, setMinRevGrowth] = useState("");
  const [mcapCategory, setMcapCategory] = useState("All");
  const [sector, setSector] = useState("All");
  const [sectors, setSectors] = useState<string[]>([]);
  const [items, setItems] = useState<StockItem[]>([]);
  const [loading, setLoading] = useState(true);

  async function runScan(overridePreset?: string) {
    setLoading(true);
    const activePreset = overridePreset !== undefined ? overridePreset : preset;
    try {
      const res = await marketApi.scanStocks({
        preset: activePreset || undefined,
        max_pe: maxPe ? Number(maxPe) : undefined,
        min_roe: minRoe ? Number(minRoe) : undefined,
        max_debt_equity: maxDebt ? Number(maxDebt) : undefined,
        min_revenue_growth: minRevGrowth ? Number(minRevGrowth) : undefined,
        market_cap_category: mcapCategory !== "All" ? mcapCategory : undefined,
        sector: sector !== "All" ? sector : undefined,
      });
      setItems(res.items);
      if (res.sectors?.length) setSectors(res.sectors);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    runScan("");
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
    marketApi.scanStocks({}).then((res) => setItems(res.items));
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <Filter className="h-6 w-6 text-emerald-400" />
          Quant Market Scanner
        </h1>
        <p className="text-sm text-muted-foreground">
          Screen NSE stocks by PE, ROE, Debt/Equity, Revenue Growth &amp; Market Cap or one-click strategy presets.
        </p>
      </div>

      {/* Strategy Presets */}
      <div className="flex flex-wrap gap-2">
        {PRESETS.map((p) => (
          <button
            key={p.label}
            onClick={() => {
              setPreset(p.key);
              runScan(p.key);
            }}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-all",
              preset === p.key
                ? "border-emerald-500/40 bg-emerald-500 text-slate-950"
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
              className="h-10 w-full rounded-xl border border-border bg-background/70 px-3 text-sm"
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
              className="h-10 w-full rounded-xl border border-border bg-background/70 px-3 text-sm"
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

        <div className="mt-4 flex items-center justify-between">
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

      {/* Scanner Results Table */}
      <Card>
        {loading ? (
          <div className="h-64 animate-pulse rounded-xl bg-secondary/40" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="pb-2.5">Ticker &amp; Sector</th>
                  <th className="pb-2.5 text-right">CMP</th>
                  <th className="pb-2.5 text-right">1D %</th>
                  <th className="pb-2.5 text-right">Market Cap</th>
                  <th className="pb-2.5 text-right">PE</th>
                  <th className="pb-2.5 text-right">ROE</th>
                  <th className="pb-2.5 text-right">D/E</th>
                  <th className="pb-2.5 text-right">Rev Gr%</th>
                  <th className="pb-2.5 text-right">Div %</th>
                  <th className="pb-2.5 text-right">AI Score</th>
                  <th className="pb-2.5 text-right">Verdict</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {items.map((s) => (
                  <tr key={s.ticker} className="hover:bg-secondary/35">
                    <td className="py-3">
                      <Link href={`/analysis?ticker=${s.ticker}`} className="font-bold hover:text-emerald-400">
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
                    <td className="py-3 text-right font-mono text-xs">{formatCrores(s.market_cap_cr)}</td>
                    <td className="py-3 text-right font-mono text-xs">{s.pe_ratio.toFixed(1)}x</td>
                    <td className="py-3 text-right font-mono text-xs">{s.roe.toFixed(1)}%</td>
                    <td className="py-3 text-right font-mono text-xs">{s.debt_to_equity.toFixed(2)}</td>
                    <td className="py-3 text-right font-mono text-xs">{s.revenue_growth_yoy.toFixed(1)}%</td>
                    <td className="py-3 text-right font-mono text-xs">{s.dividend_yield.toFixed(2)}%</td>
                    <td className="py-3 text-right font-mono font-bold text-emerald-400">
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
        )}
      </Card>
    </div>
  );
}
