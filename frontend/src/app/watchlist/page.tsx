"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Bookmark, Plus, Trash2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { marketApi } from "@/lib/api";
import type { WatchlistItem } from "@/lib/types";
import { cn, formatINR, formatSignedPct, ratingTone } from "@/lib/utils";

export default function WatchlistPage() {
  const [items, setItems] = useState<WatchlistItem[]>([]);
  const [ticker, setTicker] = useState("");
  const [targetPrice, setTargetPrice] = useState("");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadWatchlist() {
    setLoading(true);
    try {
      const res = await marketApi.getWatchlist();
      setItems(res.items);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load watchlist");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadWatchlist();
  }, []);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await marketApi.addToWatchlist(
        ticker,
        targetPrice ? Number(targetPrice) : undefined,
        notes
      );
      setItems(res.items);
      setTicker("");
      setTargetPrice("");
      setNotes("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add stock");
    }
  }

  async function handleRemove(sym: string) {
    try {
      const res = await marketApi.removeFromWatchlist(sym);
      setItems(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove stock");
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <Bookmark className="h-6 w-6 text-emerald-400" />
          Smart Watchlist &amp; 52-Week Radar
        </h1>
        <p className="text-sm text-muted-foreground">
          Track saved NSE equities, daily price changes, 52-Week High/Low range positioning, and AI targets.
        </p>
      </div>

      <Card>
        <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <Input
            placeholder="Ticker (e.g., TITAN, BEL, TCS)"
            value={ticker}
            onChange={(e) => setTicker(e.target.value.toUpperCase())}
            required
          />
          <Input
            type="number"
            step="any"
            placeholder="Target Price ₹ (optional)"
            value={targetPrice}
            onChange={(e) => setTargetPrice(e.target.value)}
          />
          <Input
            placeholder="Thesis note (optional)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          <Button type="submit">
            <Plus className="h-4 w-4" /> Save to Watchlist
          </Button>
        </form>
        {error && <p className="mt-2 text-xs text-rose-400">{error}</p>}
      </Card>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="glass-card h-40 rounded-2xl animate-pulse" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <Card>
          <p className="text-sm text-muted-foreground">
            Your watchlist is empty. Add tickers like RELIANCE, TCS, or HAL above.
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {items.map((w) => (
            <Card key={w.ticker} className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <Link
                      href={`/analysis?ticker=${w.ticker}`}
                      className="text-lg font-bold hover:text-emerald-400"
                    >
                      {w.ticker}
                    </Link>
                    <Badge tone={ratingTone(w.ai_rating)}>
                      {w.ai_rating} ({w.ai_score})
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {w.name} · {w.sector}
                  </p>
                </div>

                <div className="text-right">
                  <p className="text-xl font-bold font-mono">{formatINR(w.cmp)}</p>
                  <p
                    className={cn(
                      "text-xs font-mono font-semibold",
                      w.day_change_pct >= 0 ? "text-emerald-400" : "text-rose-400"
                    )}
                  >
                    {w.day_change >= 0 ? "+" : ""}
                    {w.day_change.toFixed(2)} ({formatSignedPct(w.day_change_pct)})
                  </p>
                </div>
              </div>

              {/* 52-Week High / Low Range Slider */}
              <div>
                <div className="flex justify-between text-[11px] font-mono text-muted-foreground mb-1">
                  <span>52W Low: {formatINR(w.low_52w)}</span>
                  <span>Position: {w.range_52w_pct}%</span>
                  <span>52W High: {formatINR(w.high_52w)}</span>
                </div>
                <div className="relative h-2 rounded-full bg-secondary">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-amber-400 to-emerald-400"
                    style={{ width: `${w.range_52w_pct}%` }}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-1 text-xs text-muted-foreground border-t border-border/60">
                <div className="truncate">
                  {w.target_price && (
                    <span className="font-mono text-emerald-400 mr-2">
                      Target: {formatINR(w.target_price)}
                    </span>
                  )}
                  <span>{w.notes || `PE ${w.pe_ratio}x · ROE ${w.roe}%`}</span>
                </div>
                <button
                  onClick={() => handleRemove(w.ticker)}
                  className="rounded-lg p-1.5 text-muted-foreground hover:bg-rose-500/15 hover:text-rose-400"
                  title="Remove from watchlist"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
