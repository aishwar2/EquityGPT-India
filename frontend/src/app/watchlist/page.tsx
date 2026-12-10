"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Bell,
  Bookmark,
  CheckCircle2,
  Clock,
  Mail,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { marketApi } from "@/lib/api";
import type { MarketSearchItem, WatchlistItem } from "@/lib/types";
import { cn, formatINR, formatSignedPct, ratingTone } from "@/lib/utils";
import { useAppStore } from "@/store/useAppStore";

type WatchExchange = "AUTO" | "NSE" | "BSE" | "MCX";
type FilterExchange = "ALL" | "NSE" | "BSE" | "MCX";

const QUICK_WATCH_PICKS: Array<{ ticker: string; exchange: WatchExchange; label: string }> = [
  { ticker: "WIPRO", exchange: "NSE", label: "+ WIPRO (NSE)" },
  { ticker: "SUZLON", exchange: "BSE", label: "+ SUZLON (BSE)" },
  { ticker: "MCX", exchange: "NSE", label: "+ MCX (NSE)" },
  { ticker: "BSE", exchange: "NSE", label: "+ BSE (NSE)" },
  { ticker: "GOLD", exchange: "MCX", label: "+ GOLD (MCX)" },
  { ticker: "SILVER", exchange: "MCX", label: "+ SILVER (MCX)" },
  { ticker: "CRUDEOIL", exchange: "MCX", label: "+ CRUDEOIL (MCX)" },
];

export default function WatchlistPage() {
  const { user } = useAppStore();
  const [items, setItems] = useState<WatchlistItem[]>([]);
  const [exchangeFilter, setExchangeFilter] = useState<FilterExchange>("ALL");
  const [ticker, setTicker] = useState("");
  const [addExchange, setAddExchange] = useState<WatchExchange>("AUTO");
  const [targetPrice, setTargetPrice] = useState("");
  const [notes, setNotes] = useState("");
  const [suggestions, setSuggestions] = useState<MarketSearchItem[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);

  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // End-of-Day Watchlist Alert state
  const [alertsEnabled, setAlertsEnabled] = useState(false);
  const [alertEmail, setAlertEmail] = useState("");
  const [alertTime, setAlertTime] = useState("15:45");
  const [lastAlertDate, setLastAlertDate] = useState("");
  const [savingAlerts, setSavingAlerts] = useState(false);
  const [sendingAlert, setSendingAlert] = useState(false);
  const [alertPreview, setAlertPreview] = useState<string | null>(null);
  const [alertStatusMsg, setAlertStatusMsg] = useState<string | null>(null);

  async function loadWatchlistAndAlerts() {
    setLoading(true);
    try {
      const [wRes, aRes] = await Promise.all([
        marketApi.getWatchlist(),
        marketApi.getWatchlistAlerts(),
      ]);
      setItems(wRes.items);
      setAlertsEnabled(aRes.eod_alerts_enabled);
      setAlertEmail(
        aRes.alert_email || (user?.email && user.email.includes("@") ? user.email : "")
      );
      setAlertTime(aRes.alert_send_time_ist || "15:45");
      setLastAlertDate(aRes.last_eod_alert_date || "");
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load watchlist");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadWatchlistAndAlerts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const q = ticker.trim();
    if (!showSuggestions || q.length < 2) {
      setSuggestions([]);
      return;
    }
    const timer = setTimeout(() => {
      const searchExch = addExchange === "AUTO" ? "ALL" : addExchange;
      marketApi
        .searchUniverse(q, searchExch)
        .then((res) => setSuggestions(res.items))
        .catch(() => setSuggestions([]));
    }, 220);
    return () => clearTimeout(timer);
  }, [ticker, addExchange, showSuggestions]);

  const exchangeCounts = useMemo(() => {
    const counts = { ALL: items.length, NSE: 0, BSE: 0, MCX: 0 };
    for (const item of items) {
      const exch = (item.exchange || "NSE").toUpperCase();
      if (exch === "NSE") counts.NSE += 1;
      else if (exch === "BSE") counts.BSE += 1;
      else if (exch === "MCX") counts.MCX += 1;
    }
    return counts;
  }, [items]);

  const filteredItems = useMemo(() => {
    if (exchangeFilter === "ALL") return items;
    return items.filter((w) => (w.exchange || "NSE").toUpperCase() === exchangeFilter);
  }, [items, exchangeFilter]);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!ticker.trim()) return;
    setAdding(true);
    setError(null);
    setNotice(null);
    setShowSuggestions(false);
    try {
      const res = await marketApi.addToWatchlist(
        ticker.trim(),
        targetPrice ? Number(targetPrice) : undefined,
        notes,
        addExchange
      );
      setItems(res.items);
      setNotice(`Added ${ticker.trim().toUpperCase()} to your watchlist.`);
      setTicker("");
      setTargetPrice("");
      setNotes("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add stock");
    } finally {
      setAdding(false);
    }
  }

  async function handleQuickAdd(sym: string, exch: WatchExchange) {
    setAdding(true);
    setError(null);
    setNotice(null);
    try {
      const res = await marketApi.addToWatchlist(sym, undefined, `${exch} Watch`, exch);
      setItems(res.items);
      setNotice(`Added ${sym} (${exch}) to your watchlist.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not add ${sym}`);
    } finally {
      setAdding(false);
    }
  }

  async function handleSyncPrices() {
    setSyncing(true);
    setError(null);
    setNotice(null);
    try {
      const res = await marketApi.syncWatchlist();
      setItems(res.items);
      setNotice(`Synced live NSE/BSE/MCX prices for ${res.synced} watchlist instruments.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to sync prices");
    } finally {
      setSyncing(false);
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

  async function handleSaveAlerts(e: React.FormEvent) {
    e.preventDefault();
    setSavingAlerts(true);
    setError(null);
    setAlertStatusMsg(null);
    try {
      const res = await marketApi.updateWatchlistAlerts({
        eod_alerts_enabled: alertsEnabled,
        alert_email: alertEmail.trim(),
        alert_send_time_ist: alertTime,
      });
      setAlertsEnabled(res.eod_alerts_enabled);
      setAlertEmail(res.alert_email);
      setAlertTime(res.alert_send_time_ist);
      setAlertStatusMsg(
        res.eod_alerts_enabled
          ? `Daily End-of-Day alerts enabled for ${res.alert_email} at ${res.alert_send_time_ist} IST.`
          : "Daily End-of-Day alerts paused."
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save alert settings");
    } finally {
      setSavingAlerts(false);
    }
  }

  async function handleSendAlertNow() {
    setSendingAlert(true);
    setError(null);
    setAlertStatusMsg(null);
    try {
      const res = await marketApi.sendWatchlistAlertNow(alertEmail.trim() || undefined);
      setLastAlertDate(res.report_date_ist);
      setAlertPreview(res.preview_text);
      setAlertStatusMsg(
        res.delivery === "smtp"
          ? `EOD Watchlist Performance Alert emailed to ${res.recipient_email} (${res.items_count} instruments).`
          : `EOD Alert generated for ${res.recipient_email} (Local Preview — set SMTP_HOST in .env for live email delivery).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send EOD alert");
    } finally {
      setSendingAlert(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Bookmark className="h-6 w-6 text-sky-600 dark:text-sky-400" />
            Smart Watchlist (NSE · BSE · MCX)
          </h1>
          <p className="text-sm text-muted-foreground">
            Track any NSE stock, BSE equity, or MCX commodity with live price sync and End-of-Day performance alerts.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={handleSyncPrices}
          disabled={syncing || items.length === 0}
          className="w-full sm:w-auto"
        >
          <RefreshCw className={cn("h-4 w-4 text-sky-600 dark:text-sky-400", syncing && "animate-spin")} />
          {syncing ? "Syncing Prices..." : "Sync Watchlist Prices"}
        </Button>
      </div>

      {/* Add NSE / BSE / MCX Form */}
      <Card className="space-y-3">
        <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <select
            aria-label="Watchlist exchange"
            value={addExchange}
            onChange={(e) => setAddExchange(e.target.value as WatchExchange)}
            className="sm:col-span-2 h-11 sm:h-10 rounded-xl border border-border bg-background/70 px-3 text-base sm:text-sm font-semibold"
          >
            <option value="AUTO">All Exchanges</option>
            <option value="NSE">NSE</option>
            <option value="BSE">BSE</option>
            <option value="MCX">MCX</option>
          </select>

          <div className="relative sm:col-span-4">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Any NSE/BSE/MCX ticker (WIPRO, SUZLON, GOLD...)"
              value={ticker}
              onFocus={() => setShowSuggestions(true)}
              onBlur={() => setTimeout(() => setShowSuggestions(false), 180)}
              onChange={(e) => {
                setTicker(e.target.value.toUpperCase());
                setShowSuggestions(true);
              }}
              className="pl-9 font-mono uppercase"
              required
            />
            {showSuggestions && suggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-12 z-40 max-h-64 overflow-y-auto rounded-xl border border-border bg-card/95 backdrop-blur-xl shadow-2xl divide-y divide-border/60">
                {suggestions.map((s) => {
                  const targetExch: WatchExchange =
                    s.exchange === "BSE" || s.exchange === "MCX" || s.exchange === "NSE"
                      ? s.exchange
                      : "AUTO";
                  return (
                    <button
                      key={`${s.exchange}:${s.ticker}`}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setTicker(s.ticker);
                        setAddExchange(targetExch);
                        setShowSuggestions(false);
                      }}
                      className="w-full px-3 py-2 text-left hover:bg-secondary/70 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold font-mono">{s.ticker}</p>
                        <p className="text-[11px] text-muted-foreground truncate">{s.name}</p>
                      </div>
                      <Badge className="shrink-0 text-[10px] font-mono">{s.exchange}</Badge>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <Input
            type="number"
            step="any"
            placeholder="Target ₹ (optional)"
            value={targetPrice}
            onChange={(e) => setTargetPrice(e.target.value)}
            className="sm:col-span-2"
          />
          <Input
            placeholder="Thesis note (optional)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="sm:col-span-2"
          />
          <Button type="submit" disabled={adding} className="sm:col-span-2">
            <Plus className="h-4 w-4" /> {adding ? "Adding..." : "Add"}
          </Button>
        </form>

        {/* Quick-Add NSE / BSE / MCX Strip */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 sm:flex-wrap pt-1">
          <span className="shrink-0 text-[11px] font-medium text-muted-foreground">
            Quick Add:
          </span>
          {QUICK_WATCH_PICKS.map((q) => (
            <button
              key={`${q.exchange}:${q.ticker}`}
              type="button"
              disabled={adding}
              onClick={() => handleQuickAdd(q.ticker, q.exchange)}
              className="shrink-0 rounded-lg border border-border bg-secondary/40 px-2.5 py-1 text-[11px] font-mono font-semibold hover:border-sky-500/40 hover:text-sky-600 dark:hover:text-sky-400 transition-colors disabled:opacity-50"
            >
              {q.label}
            </button>
          ))}
        </div>

        {error && <p className="text-xs text-rose-400">{error}</p>}
        {notice && <p className="text-xs text-sky-600 dark:text-sky-400">{notice}</p>}
      </Card>

      {/* Exchange Filter Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar rounded-xl border border-border bg-card p-1 w-full sm:w-fit">
        {(["ALL", "NSE", "BSE", "MCX"] as const).map((exch) => (
          <button
            key={exch}
            type="button"
            onClick={() => setExchangeFilter(exch)}
            className={cn(
              "flex-1 sm:flex-initial whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all",
              exchangeFilter === exch
                ? "bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {exch === "ALL" ? "All Markets" : exch} ({exchangeCounts[exch]})
          </button>
        ))}
      </div>

      {/* Watchlist Cards */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="glass-card h-40 rounded-2xl animate-pulse" />
          ))}
        </div>
      ) : filteredItems.length === 0 ? (
        <Card>
          <p className="text-sm text-muted-foreground">
            {items.length === 0
              ? "Your watchlist is empty. Add NSE, BSE, or MCX symbols above."
              : `No ${exchangeFilter} instruments in your watchlist yet.`}
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredItems.map((w) => {
            const exchLabel = (w.exchange || "NSE").toUpperCase();
            return (
              <Card key={w.ticker} className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/analysis?ticker=${encodeURIComponent(w.ticker)}&exchange=${encodeURIComponent(exchLabel)}`}
                        className="text-lg font-bold hover:text-sky-600 dark:hover:text-sky-400"
                      >
                        {w.ticker}
                      </Link>
                      <Badge className="font-mono text-[10px]">{exchLabel}</Badge>
                      <Badge tone={ratingTone(w.ai_rating)}>
                        {w.ai_rating} ({w.ai_score})
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground truncate">
                      {w.name} · {w.sector}
                    </p>
                  </div>

                  <div className="text-right shrink-0">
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
                      className="h-full rounded-full bg-gradient-to-r from-sky-400 to-blue-600"
                      style={{ width: `${w.range_52w_pct}%` }}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 text-xs text-muted-foreground border-t border-border/60">
                  <div className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    {w.target_price && (
                      <span className="font-mono text-sky-600 dark:text-sky-400 font-semibold">
                        Target: {formatINR(w.target_price)}
                      </span>
                    )}
                    <span className="truncate">
                      {w.notes ||
                        (exchLabel === "MCX"
                          ? "MCX Commodity Futures Benchmark"
                          : `PE ${w.pe_ratio}x · ROE ${w.roe}%`)}
                    </span>
                  </div>
                  <button
                    onClick={() => handleRemove(w.ticker)}
                    className="shrink-0 rounded-lg p-2 text-muted-foreground hover:bg-rose-500/15 hover:text-rose-400"
                    title="Remove from watchlist"
                    aria-label={`Remove ${w.ticker} from watchlist`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* End-of-Day Watchlist Performance Alerts */}
      <Card className="border-sky-500/25 space-y-4">
        <CardHeader className="mb-0 flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-sky-600 dark:text-sky-400" />
            <CardTitle className="text-base">
              End-of-Day Watchlist Performance Alerts
            </CardTitle>
          </div>
          {lastAlertDate && (
            <Badge className="text-[11px] font-mono">
              Last sent: {lastAlertDate}
            </Badge>
          )}
        </CardHeader>

        <p className="text-xs text-muted-foreground">
          Receive a daily End-of-Day summary of your NSE, BSE, and MCX watchlist gainers, decliners, target-price hits, and AI ratings.
        </p>

        <form onSubmit={handleSaveAlerts} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <label className="sm:col-span-3 flex items-center gap-2 rounded-xl border border-border bg-background/50 px-3 h-11 sm:h-10 text-xs font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={alertsEnabled}
              onChange={(e) => setAlertsEnabled(e.target.checked)}
              className="h-4 w-4 accent-sky-500"
            />
            Enable Daily EOD Alert
          </label>

          <div className="sm:col-span-4">
            <label className="block text-[11px] font-medium text-muted-foreground mb-1">
              Recipient Email
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input
                type="email"
                placeholder="alerts@example.com"
                value={alertEmail}
                onChange={(e) => setAlertEmail(e.target.value)}
                className="pl-9"
              />
            </div>
          </div>

          <div className="sm:col-span-2">
            <label className="block text-[11px] font-medium text-muted-foreground mb-1">
              Time (IST)
            </label>
            <div className="relative">
              <Clock className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <select
                aria-label="Alert send time IST"
                value={alertTime}
                onChange={(e) => setAlertTime(e.target.value)}
                className="h-11 sm:h-10 w-full rounded-xl border border-border bg-background/70 pl-9 pr-3 text-base sm:text-sm"
              >
                <option value="15:35">15:35 IST (NSE/BSE Close)</option>
                <option value="15:45">15:45 IST (EOD Default)</option>
                <option value="16:00">16:00 IST</option>
                <option value="18:00">18:00 IST</option>
                <option value="23:35">23:35 IST (MCX Close)</option>
              </select>
            </div>
          </div>

          <div className="sm:col-span-3 flex flex-col sm:flex-row gap-2">
            <Button
              type="submit"
              variant="secondary"
              disabled={savingAlerts}
              className="flex-1"
            >
              {savingAlerts ? "Saving..." : "Save Settings"}
            </Button>
            <Button
              type="button"
              disabled={sendingAlert}
              onClick={handleSendAlertNow}
              className="flex-1"
            >
              <Send className="h-3.5 w-3.5" />
              {sendingAlert ? "Sending..." : "Send Now"}
            </Button>
          </div>
        </form>

        {alertStatusMsg && (
          <div className="flex items-start gap-2 rounded-xl border border-sky-500/30 bg-sky-500/10 px-3.5 py-2.5 text-xs text-sky-800 dark:text-sky-300">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400 mt-0.5" />
            <span>{alertStatusMsg}</span>
          </div>
        )}

        {alertPreview && (
          <pre className="max-h-60 overflow-y-auto rounded-xl border border-border bg-background/70 p-3.5 text-[11px] font-mono whitespace-pre-wrap text-foreground">
            {alertPreview}
          </pre>
        )}
      </Card>
    </div>
  );
}
