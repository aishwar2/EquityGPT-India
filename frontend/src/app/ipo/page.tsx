"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowUpRight,
  Bell,
  Bot,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Coins,
  Info,
  Layers,
  Mail,
  RefreshCw,
  Rocket,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Target,
  ThumbsUp,
  TrendingUp,
  X,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { marketApi } from "@/lib/api";
import type { IPOGmpChangeItem, IPOItem } from "@/lib/types";
import { allotmentTone, applyTone, cn, formatCrores, formatINR, ratingTone } from "@/lib/utils";
import { useAppStore } from "@/store/useAppStore";

type IPOQuickFilter = "all" | "apply" | "high_allotment" | "top_earning" | "high_gmp";

function estimatedProfitPerLot(ipo: IPOItem): number {
  return ipo.estimated_profit_per_lot ?? ipo.estimated_listing_gain_per_lot ?? ipo.gmp * ipo.lot_size;
}

function IPOTrackerContent() {
  const { user } = useAppStore();
  const searchParams = useSearchParams();
  const requestedSymbol = searchParams.get("symbol")?.toUpperCase() || "";

  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [quickFilter, setQuickFilter] = useState<IPOQuickFilter>("top_earning");
  const [searchQuery, setSearchQuery] = useState("");
  const [items, setItems] = useState<IPOItem[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [gmpChanges, setGmpChanges] = useState<IPOGmpChangeItem[]>([]);
  const [syncMeta, setSyncMeta] = useState<{ date?: string; syncedAt?: string; source?: string }>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedIpo, setSelectedIpo] = useState<IPOItem | null>(null);
  const [alertsExpanded, setAlertsExpanded] = useState(false);

  // Upcoming IPO & GMP Change Alerts state
  const [ipoAlertsEnabled, setIpoAlertsEnabled] = useState(false);
  const [ipoAlertEmail, setIpoAlertEmail] = useState("");
  const [lastIpoAlertAt, setLastIpoAlertAt] = useState("");
  const [savingAlerts, setSavingAlerts] = useState(false);
  const [sendingAlert, setSendingAlert] = useState(false);
  const [alertNotice, setAlertNotice] = useState<string | null>(null);
  const [alertError, setAlertError] = useState<string | null>(null);
  const [alertPreview, setAlertPreview] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const [res, alertRes] = await Promise.all([
          marketApi.listIpos(statusFilter),
          marketApi.getIpoAlerts().catch(() => null),
        ]);
        if (!active) return;
        setItems(res.items);
        setCounts(res.counts);
        setGmpChanges(res.gmp_changes || []);
        setSyncMeta({ date: res.date, syncedAt: res.synced_at, source: res.source });
        if (requestedSymbol) {
          const match = res.items.find((item) => item.symbol.toUpperCase() === requestedSymbol);
          if (match) setSelectedIpo(match);
        }
        if (alertRes) {
          setIpoAlertsEnabled(alertRes.ipo_alerts_enabled);
          setIpoAlertEmail(
            alertRes.ipo_alert_email || (user?.email && user.email.includes("@") ? user.email : "")
          );
          setLastIpoAlertAt(alertRes.last_ipo_alert_at || "");
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, requestedSymbol]);

  const summaryStats = useMemo(() => {
    const applyCount = items.filter((i) =>
      String(i.should_apply || "").toLowerCase().startsWith("apply")
    ).length;
    const highAllotmentCount = items.filter((i) => i.allotment_chance === "High").length;
    const positiveGmpCount = items.filter((i) => i.gmp > 0).length;
    return { applyCount, highAllotmentCount, positiveGmpCount };
  }, [items]);

  const visibleItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = items.filter((ipo) => {
      if (quickFilter === "apply" && !String(ipo.should_apply || "").toLowerCase().startsWith("apply")) {
        return false;
      }
      if (quickFilter === "high_allotment" && ipo.allotment_chance !== "High") {
        return false;
      }
      if (quickFilter === "high_gmp" && ipo.gmp <= 0) {
        return false;
      }
      if (!q) return true;
      return (
        ipo.company.toLowerCase().includes(q) ||
        ipo.symbol.toLowerCase().includes(q) ||
        ipo.sector.toLowerCase().includes(q)
      );
    });

    if (quickFilter === "top_earning") {
      return filtered.sort((a, b) => estimatedProfitPerLot(b) - estimatedProfitPerLot(a));
    }
    if (quickFilter === "high_gmp") {
      return filtered.sort((a, b) => b.gmp_pct - a.gmp_pct);
    }
    return filtered;
  }, [items, quickFilter, searchQuery]);

  async function handleRefreshLive() {
    setRefreshing(true);
    try {
      const res = await marketApi.syncIpos(statusFilter);
      setItems(res.items);
      setCounts(res.counts);
      setGmpChanges(res.gmp_changes || []);
      setSyncMeta({ date: res.date, syncedAt: res.synced_at, source: res.source });
      if (selectedIpo) {
        const refreshed = res.items.find((item) => item.symbol === selectedIpo.symbol);
        if (refreshed) setSelectedIpo(refreshed);
      }
    } finally {
      setRefreshing(false);
    }
  }

  async function handleSaveIpoAlerts(e: React.FormEvent) {
    e.preventDefault();
    setSavingAlerts(true);
    setAlertError(null);
    setAlertNotice(null);
    try {
      const updated = await marketApi.updateIpoAlerts({
        ipo_alerts_enabled: ipoAlertsEnabled,
        ipo_alert_email: ipoAlertEmail.trim(),
      });
      setIpoAlertsEnabled(updated.ipo_alerts_enabled);
      setIpoAlertEmail(updated.ipo_alert_email);
      setLastIpoAlertAt(updated.last_ipo_alert_at);
      setAlertNotice(
        updated.ipo_alerts_enabled
          ? `Automatic Upcoming IPO & GMP change alerts enabled for ${updated.ipo_alert_email}.`
          : "Automatic IPO & GMP email alerts paused."
      );
    } catch (err) {
      setAlertError(err instanceof Error ? err.message : "Failed to save IPO alert settings");
    } finally {
      setSavingAlerts(false);
    }
  }

  async function handleSendIpoAlertNow() {
    setSendingAlert(true);
    setAlertError(null);
    setAlertNotice(null);
    setAlertPreview(null);
    try {
      const res = await marketApi.sendIpoAlertNow(ipoAlertEmail.trim() || undefined);
      setAlertPreview(res.preview_text);
      setLastIpoAlertAt(res.report_date_ist);
      setAlertNotice(
        res.delivery === "smtp"
          ? `Upcoming IPO & GMP alert emailed live to ${res.recipient_email}.`
          : `IPO & GMP alert generated in dev preview for ${res.recipient_email}.`
      );
    } catch (err) {
      setAlertError(err instanceof Error ? err.message : "Failed to send IPO & GMP alert");
    } finally {
      setSendingAlert(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            <Sparkles className="h-3.5 w-3.5" />
            AI IPO Advisory · Apply / Risk / Lot Gains / Allotment
          </div>
          <h1 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight flex items-center gap-2">
            <Rocket className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
            Indian IPO Tracker &amp; GMP Intelligence
          </h1>
          <p className="text-sm text-muted-foreground">
            See IPO nature, AI &quot;Should We Apply?&quot; verdict, risk rating, 1-lot cost &amp;
            estimated profit, and allotment chances. Click any IPO for full breakdown.
          </p>
          <p className="mt-1 text-xs font-mono text-emerald-700 dark:text-emerald-400">
            Source: {syncMeta.source || "NSE India + IPOWatch GMP"}
            {syncMeta.date ? ` · IST Date: ${syncMeta.date}` : ""}
            {syncMeta.syncedAt ? ` · Last Sync: ${syncMeta.syncedAt}` : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAlertsExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2 text-xs font-semibold text-foreground hover:border-emerald-500/40 transition-all"
          >
            <Bell className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            {ipoAlertsEnabled ? "Alerts Active" : "Email Alerts"}
          </button>

          <button
            type="button"
            onClick={handleRefreshLive}
            disabled={refreshing || loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50 transition-all"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />
            {refreshing ? "Syncing Live IPOs..." : "Refresh Live IPOs"}
          </button>
        </div>
      </div>

      {/* IPO Status & AI Overview KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <Card className="border-emerald-500/25 p-4">
          <p className="text-xs font-semibold text-muted-foreground">Open / Upcoming</p>
          <p className="mt-1 text-2xl font-extrabold font-mono text-foreground">
            {counts.open ?? 0}{" "}
            <span className="text-sm font-semibold text-muted-foreground">
              Open · {counts.upcoming ?? 0} Upcoming
            </span>
          </p>
        </Card>
        <Card className="border-blue-500/25 p-4">
          <p className="text-xs font-semibold text-muted-foreground">AI Apply Recommendations</p>
          <p className="mt-1 text-2xl font-extrabold font-mono text-emerald-600 dark:text-emerald-400">
            {summaryStats.applyCount}{" "}
            <span className="text-xs font-sans font-semibold text-muted-foreground">
              in current view
            </span>
          </p>
        </Card>
        <Card className="border-purple-500/25 p-4">
          <p className="text-xs font-semibold text-muted-foreground">Positive GMP Issues</p>
          <p className="mt-1 text-2xl font-extrabold font-mono text-blue-600 dark:text-blue-400">
            {summaryStats.positiveGmpCount}{" "}
            <span className="text-xs font-sans font-semibold text-muted-foreground">
              with listing premium
            </span>
          </p>
        </Card>
        <Card className="border-amber-500/25 p-4">
          <p className="text-xs font-semibold text-muted-foreground">High Allotment Odds</p>
          <p className="mt-1 text-2xl font-extrabold font-mono text-amber-600 dark:text-amber-400">
            {summaryStats.highAllotmentCount}{" "}
            <span className="text-xs font-sans font-semibold text-muted-foreground">
              favorable retail chance
            </span>
          </p>
        </Card>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1 overflow-x-auto no-scrollbar rounded-xl border border-border bg-card p-1">
            {[
              { key: "all", label: "All IPOs" },
              { key: "open", label: `Open (${counts.open ?? 0})` },
              { key: "upcoming", label: `Upcoming (${counts.upcoming ?? 0})` },
              { key: "closed", label: `Closed (${counts.closed ?? 0})` },
            ].map((tab) => (
              <button
                key={tab.key}
                onClick={() => setStatusFilter(tab.key)}
                className={cn(
                  "whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-all",
                  statusFilter === tab.key
                    ? "bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex min-w-0 max-w-full gap-1 overflow-x-auto rounded-xl border border-border bg-card p-1 no-scrollbar">
            {([
              { key: "top_earning", label: "Top Est. Lot Gain" },
              { key: "high_gmp", label: "Highest GMP" },
              { key: "apply", label: "AI Apply Picks" },
              { key: "high_allotment", label: "High Allotment" },
              { key: "all", label: "All Verdicts" },
            ] satisfies Array<{ key: IPOQuickFilter; label: string }>).map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={() => setQuickFilter(chip.key)}
                className={cn(
                  "whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-all",
                  quickFilter === chip.key
                    ? "bg-blue-600 text-white dark:bg-blue-500"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Filter IPO by name, symbol, sector..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9"
          />
        </div>
      </div>
      <p className="text-[11px] text-muted-foreground">
        “Top Est. Lot Gain” ranks by estimated listing profit per lot. GMP-based estimates can change and are not guaranteed returns.
      </p>

      {/* Collapsible Upcoming IPO & GMP Change Email Alerts */}
      {(alertsExpanded || alertNotice || alertError || alertPreview) && (
        <Card className="border-sky-500/25 space-y-4">
          <CardHeader className="mb-0 flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <CardTitle className="text-base">Upcoming IPO &amp; GMP Change Email Alerts</CardTitle>
            </div>
            <Badge
              tone={
                ipoAlertsEnabled
                  ? "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30"
                  : undefined
              }
            >
              {ipoAlertsEnabled ? "Auto Alerts Active" : "Alerts Paused"}
            </Badge>
          </CardHeader>

          <p className="text-xs text-muted-foreground">
            Get instant colorful email notifications whenever new upcoming IPOs open on NSE or Grey
            Market Premium (GMP) changes occur.
            {lastIpoAlertAt ? ` Last sent: ${lastIpoAlertAt}.` : ""}
          </p>

          <form onSubmit={handleSaveIpoAlerts} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-5">
              <label className="text-[11px] font-medium text-muted-foreground">Alert Email Address</label>
              <div className="relative mt-1">
                <Mail className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  type="email"
                  placeholder="you@domain.com"
                  value={ipoAlertEmail}
                  onChange={(e) => setIpoAlertEmail(e.target.value)}
                  className="pl-9"
                />
              </div>
            </div>

            <label className="md:col-span-3 flex items-center gap-2 rounded-xl border border-border bg-background/40 px-3 h-11 sm:h-10 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={ipoAlertsEnabled}
                onChange={(e) => setIpoAlertsEnabled(e.target.checked)}
                className="h-4 w-4 accent-sky-500"
              />
              Auto-email on GMP/IPO change
            </label>

            <div className="md:col-span-4 flex flex-wrap gap-2">
              <Button type="submit" disabled={savingAlerts} className="flex-1 whitespace-nowrap">
                {savingAlerts ? "Saving..." : "Save Alerts"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={sendingAlert}
                onClick={handleSendIpoAlertNow}
                className="flex-1 whitespace-nowrap"
              >
                <Send className="h-3.5 w-3.5" />
                {sendingAlert ? "Sending..." : "Send Alert Now"}
              </Button>
            </div>
          </form>

          {alertError && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-400">
              {alertError}
            </div>
          )}
          {alertNotice && (
            <div className="flex items-center gap-2 rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs text-sky-800 dark:text-sky-300">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
              <span>{alertNotice}</span>
            </div>
          )}
          {alertPreview && (
            <pre className="max-h-48 overflow-auto rounded-xl border border-border bg-background/70 p-3 text-[11px] font-mono whitespace-pre-wrap text-muted-foreground">
              {alertPreview}
            </pre>
          )}
        </Card>
      )}

      {gmpChanges.length > 0 && (
        <div className="rounded-2xl border border-amber-500/25 bg-amber-500/5 px-4 py-3 flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-amber-700 dark:text-amber-300">Latest GMP Moves:</span>
          {gmpChanges.map((chg) => (
            <Badge
              key={chg.symbol}
              tone={
                chg.gmp_change > 0
                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30"
                  : "bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30"
              }
              className="font-mono"
            >
              {chg.symbol}: ₹{chg.prev_gmp} → ₹{chg.gmp} ({chg.gmp_change > 0 ? "+" : ""}
              ₹{chg.gmp_change} {chg.gmp_change > 0 ? "↑" : "↓"})
            </Badge>
          ))}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="glass-card h-64 rounded-2xl animate-pulse" />
          ))}
        </div>
      ) : visibleItems.length === 0 ? (
        <Card className="p-8 text-center">
          <p className="text-sm font-semibold">No IPOs match the selected filter.</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Reset filters or click Refresh Live IPOs to fetch the latest NSE India schedule.
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {visibleItems.map((ipo) => {
            const gmpPositive = ipo.gmp > 0;
            const gmpNegative = ipo.gmp < 0;
            const allotment = ipo.allotment_chance || "Medium";
            const applyDecision = ipo.should_apply || "Neutral / Wait";
            const ipoNature = ipo.ipo_nature || "Balanced / Selective";
            const lotPrice = ipo.lot_price ?? ipo.min_investment;
            const profitPerLot = estimatedProfitPerLot(ipo);

            return (
              <Card
                key={ipo.id}
                role="button"
                tabIndex={0}
                onClick={() => setSelectedIpo(ipo)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSelectedIpo(ipo);
                  }
                }}
                className="flex flex-col justify-between space-y-4 cursor-pointer hover:border-emerald-500/50 hover:shadow-xl transition-all group"
              >
                <div className="space-y-3">
                  {/* Top Badges & Title */}
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          tone={
                            ipo.status === "open"
                              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30"
                              : ipo.status === "upcoming"
                                ? "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30"
                                : undefined
                          }
                          className="uppercase font-mono"
                        >
                          {ipo.status}
                        </Badge>
                        <Badge className="text-[11px] font-medium">{ipo.sector}</Badge>
                        <Badge className="text-[11px] font-semibold bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/25">
                          Nature: {ipoNature}
                        </Badge>
                      </div>
                      <h2 className="mt-2 text-lg font-extrabold group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-colors">
                        {ipo.company}
                      </h2>
                      <p className="text-xs font-mono text-muted-foreground">
                        {ipo.symbol} · Size: {ipo.issue_size_cr > 0 ? formatCrores(ipo.issue_size_cr) : "TBD"} ·{" "}
                        {ipo.open_date} to {ipo.close_date}
                      </p>
                    </div>

                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                      <Badge tone={applyTone(applyDecision)} className="px-3 py-1 font-bold">
                        <ThumbsUp className="h-3.5 w-3.5" />
                        {applyDecision}
                      </Badge>
                      <Badge tone={ratingTone(ipo.ipo_rating)} className="px-2.5 py-0.5 text-[11px]">
                        <ShieldAlert className="h-3 w-3" />
                        {ipo.ipo_rating}
                      </Badge>
                      <Badge tone={allotmentTone(allotment)} className="px-2.5 py-0.5 text-[11px]">
                        <Target className="h-3 w-3" />
                        Allotment: {allotment}
                        {ipo.allotment_probability_pct ? ` (~${ipo.allotment_probability_pct}%)` : ""}
                      </Badge>
                    </div>
                  </div>

                  <p className="text-xs text-muted-foreground leading-relaxed line-clamp-2">
                    {ipo.fundamentals_note}
                  </p>

                  {/* Lot Price, Est Profit/Lot, Issue Price, GMP */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="rounded-xl border border-border bg-background/60 p-2.5">
                      <p className="text-[11px] text-muted-foreground">1 Lot Price</p>
                      <p className="mt-0.5 font-mono text-xs font-extrabold text-foreground">
                        {formatINR(lotPrice, 0)}
                      </p>
                      <p className="text-[10px] font-mono text-muted-foreground">
                        {ipo.lot_size} shares/lot
                      </p>
                    </div>

                    <div className="rounded-xl border border-border bg-background/60 p-2.5">
                      <p className="text-[11px] text-muted-foreground">Est. Profit / Lot</p>
                      <p
                        className={cn(
                          "mt-0.5 font-mono text-xs font-extrabold",
                          profitPerLot > 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : profitPerLot < 0
                              ? "text-rose-600 dark:text-rose-400"
                              : "text-muted-foreground"
                        )}
                      >
                        {profitPerLot >= 0 ? "+" : ""}
                        {formatINR(profitPerLot, 0)}
                      </p>
                      <p className="text-[10px] font-mono text-muted-foreground">
                        Est. List: {formatINR(ipo.estimated_listing_price, 0)}
                      </p>
                    </div>

                    <div className="rounded-xl border border-border bg-background/60 p-2.5">
                      <p className="text-[11px] text-muted-foreground">GMP (Gain %)</p>
                      <p
                        className={cn(
                          "mt-0.5 font-mono text-xs font-extrabold",
                          gmpPositive
                            ? "text-emerald-600 dark:text-emerald-400"
                            : gmpNegative
                              ? "text-rose-600 dark:text-rose-400"
                              : "text-muted-foreground"
                        )}
                      >
                        {ipo.gmp >= 0 ? `+₹${ipo.gmp}` : `-₹${Math.abs(ipo.gmp)}`} ({ipo.gmp >= 0 ? "+" : ""}
                        {ipo.gmp_pct}%)
                      </p>
                      {Math.abs(ipo.gmp_change ?? 0) >= 0.01 && (
                        <p
                          className={cn(
                            "text-[10px] font-mono font-semibold",
                            (ipo.gmp_change ?? 0) > 0
                              ? "text-emerald-700 dark:text-emerald-300"
                              : "text-rose-700 dark:text-rose-300"
                          )}
                        >
                          {(ipo.gmp_change ?? 0) > 0 ? "▲ +" : "▼ -"}₹
                          {Math.abs(ipo.gmp_change ?? 0)} prev
                        </p>
                      )}
                    </div>

                    <div className="rounded-xl border border-border bg-background/60 p-2.5">
                      <p className="text-[11px] text-muted-foreground">Price Band / List</p>
                      <p className="mt-0.5 font-mono text-xs font-bold">
                        ₹{ipo.issue_price_min}–₹{ipo.issue_price_max}
                      </p>
                      <p className="text-[10px] font-mono text-blue-600 dark:text-blue-400 flex items-center gap-1">
                        <Calendar className="h-3 w-3" />
                        {ipo.listing_date}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Subscription Bars & More Info CTA */}
                <div className="rounded-xl border border-border bg-secondary/40 p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold flex items-center gap-1.5">
                      <TrendingUp className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                      Subscription: <span className="font-mono font-bold">{ipo.total_subscription.toFixed(2)}x</span>
                    </span>
                    <div className="flex items-center gap-3 text-[11px] font-mono">
                      <span>QIB <strong>{ipo.qib_subscription.toFixed(1)}x</strong></span>
                      <span>NII <strong>{ipo.nii_subscription.toFixed(1)}x</strong></span>
                      <span>Retail <strong>{ipo.retail_subscription.toFixed(1)}x</strong></span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-border/60">
                    <p className="text-[11px] font-semibold text-sky-700 dark:text-sky-400">
                      AI Verdict: {ipo.ai_verdict}
                    </p>
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-blue-600 dark:text-blue-400 group-hover:translate-x-0.5 transition-transform">
                      <Info className="h-3.5 w-3.5" />
                      More Info &amp; Lot Calc
                      <ChevronRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Clickable IPO Full Details Modal */}
      {selectedIpo && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm"
          onClick={() => setSelectedIpo(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ipo-detail-title"
            className="glass-card relative w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl p-5 sm:p-6 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setSelectedIpo(null)}
              aria-label="Close IPO details"
              className="absolute right-4 top-4 rounded-xl border border-border bg-background/80 p-2 text-muted-foreground hover:text-foreground hover:bg-secondary"
            >
              <X className="h-4 w-4" />
            </button>

            {/* Header */}
            <div className="pr-10 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  tone={
                    selectedIpo.status === "open"
                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30"
                      : selectedIpo.status === "upcoming"
                        ? "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30"
                        : undefined
                  }
                  className="uppercase font-mono"
                >
                  {selectedIpo.status}
                </Badge>
                <Badge className="font-mono">{selectedIpo.symbol}</Badge>
                <span className="text-xs font-medium text-muted-foreground">{selectedIpo.sector}</span>
              </div>
              <h2 id="ipo-detail-title" className="text-xl sm:text-2xl font-extrabold tracking-tight">
                {selectedIpo.company}
              </h2>
              <div className="flex flex-wrap gap-2">
                <Badge tone={applyTone(selectedIpo.should_apply)} className="px-3 py-1 font-bold">
                  <ThumbsUp className="h-3.5 w-3.5" />
                  Should Apply: {selectedIpo.should_apply || "Neutral / Wait"}
                </Badge>
                <Badge className="px-3 py-1 bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/25">
                  Nature: {selectedIpo.ipo_nature || "Balanced / Selective"}
                </Badge>
                <Badge tone={ratingTone(selectedIpo.ipo_rating)} className="px-3 py-1">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  {selectedIpo.ipo_rating}
                </Badge>
                <Badge tone={allotmentTone(selectedIpo.allotment_chance)} className="px-3 py-1">
                  <Target className="h-3.5 w-3.5" />
                  Allotment: {selectedIpo.allotment_chance || "Medium"}
                </Badge>
              </div>
            </div>

            {/* Allotment Chances Highlight Box */}
            <div
              className={cn(
                "rounded-2xl border p-4 space-y-2",
                allotmentTone(selectedIpo.allotment_chance)
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-bold flex items-center gap-1.5">
                  <Target className="h-4 w-4" />
                  Retail Allotment Probability: {selectedIpo.allotment_chance || "Medium"}
                </span>
                {selectedIpo.allotment_probability_pct !== null &&
                  selectedIpo.allotment_probability_pct !== undefined && (
                    <span className="font-mono text-sm font-extrabold">
                      ~{selectedIpo.allotment_probability_pct}% for 1 Lot
                    </span>
                  )}
              </div>
              <p className="text-xs leading-relaxed opacity-95">
                {selectedIpo.allotment_note ||
                  "Retail allotment odds depend on retail category subscription vs available retail quota."}
              </p>
              <div className="grid grid-cols-3 gap-2 pt-1 text-[11px] font-semibold">
                {(["High", "Medium", "Low"] as const).map((tier) => {
                  const activeTier = (selectedIpo.allotment_chance || "Medium") === tier;
                  return (
                    <div
                      key={tier}
                      className={cn(
                        "rounded-lg border px-2.5 py-1.5 text-center transition-all",
                        activeTier
                          ? "border-current bg-background/80 shadow-sm font-extrabold"
                          : "border-border/60 bg-background/30 opacity-55"
                      )}
                    >
                      {tier} Chance
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Pricing, Lot & Estimated Listing Gains */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="rounded-xl border border-border bg-background/60 p-3">
                <p className="text-[11px] text-muted-foreground">Price Band</p>
                <p className="mt-1 font-mono text-sm font-bold">
                  ₹{selectedIpo.issue_price_min} – ₹{selectedIpo.issue_price_max}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-background/60 p-3">
                <p className="text-[11px] text-muted-foreground">1 Lot Price ({selectedIpo.lot_size} sh)</p>
                <p className="mt-1 font-mono text-sm font-bold">
                  {formatINR(selectedIpo.lot_price ?? selectedIpo.min_investment, 0)}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-background/60 p-3">
                <p className="text-[11px] text-muted-foreground">Issue Size</p>
                <p className="mt-1 font-mono text-sm font-bold">
                  {selectedIpo.issue_size_cr > 0 ? formatCrores(selectedIpo.issue_size_cr) : "TBD"}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-background/60 p-3">
                <p className="text-[11px] text-muted-foreground">Current GMP</p>
                <p
                  className={cn(
                    "mt-1 font-mono text-sm font-bold",
                    selectedIpo.gmp >= 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-rose-600 dark:text-rose-400"
                  )}
                >
                  {selectedIpo.gmp >= 0 ? `+₹${selectedIpo.gmp}` : `-₹${Math.abs(selectedIpo.gmp)}`} (
                  {selectedIpo.gmp >= 0 ? "+" : ""}
                  {selectedIpo.gmp_pct}%)
                </p>
              </div>
              <div className="rounded-xl border border-border bg-background/60 p-3">
                <p className="text-[11px] text-muted-foreground">Est. Listing Price</p>
                <p className="mt-1 font-mono text-sm font-bold">
                  {formatINR(selectedIpo.estimated_listing_price)}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-background/60 p-3">
                <p className="text-[11px] text-muted-foreground">Est. Profit / Lot</p>
                <p
                  className={cn(
                    "mt-1 font-mono text-sm font-bold",
                    (selectedIpo.estimated_profit_per_lot ?? selectedIpo.gmp * selectedIpo.lot_size) >= 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-rose-600 dark:text-rose-400"
                  )}
                >
                  {(selectedIpo.estimated_profit_per_lot ?? selectedIpo.gmp * selectedIpo.lot_size) >= 0
                    ? "+"
                    : ""}
                  {formatINR(
                    selectedIpo.estimated_profit_per_lot ?? selectedIpo.gmp * selectedIpo.lot_size,
                    0
                  )}
                </p>
              </div>
            </div>

            {/* Multi-Lot Investment & Estimated Gain Table */}
            <div className="rounded-xl border border-border bg-background/50 p-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold">
                <Layers className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                Lot Price &amp; Estimated Profit Breakdown
              </div>
              <div className="grid grid-cols-4 gap-2 text-center text-xs">
                {[1, 2, 3, 5].map((lots) => {
                  const inv = (selectedIpo.lot_price ?? selectedIpo.min_investment) * lots;
                  const gain =
                    (selectedIpo.estimated_profit_per_lot ?? selectedIpo.gmp * selectedIpo.lot_size) *
                    lots;
                  return (
                    <div key={lots} className="rounded-lg border border-border bg-card/70 p-2">
                      <p className="font-bold text-foreground">
                        {lots} {lots === 1 ? "Lot" : "Lots"}
                      </p>
                      <p className="text-[10px] text-muted-foreground">
                        {selectedIpo.lot_size * lots} sh
                      </p>
                      <p className="mt-1 font-mono font-semibold text-foreground">
                        {formatINR(inv, 0)}
                      </p>
                      <p
                        className={cn(
                          "font-mono text-[11px] font-bold",
                          gain >= 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-600 dark:text-rose-400"
                        )}
                      >
                        {gain >= 0 ? "+" : ""}
                        {formatINR(gain, 0)}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Schedule Timeline */}
            <div className="rounded-xl border border-border bg-secondary/35 p-3.5 grid grid-cols-3 gap-3 text-center">
              <div>
                <p className="text-[11px] text-muted-foreground">Open Date</p>
                <p className="mt-0.5 font-mono text-xs sm:text-sm font-bold">{selectedIpo.open_date}</p>
              </div>
              <div>
                <p className="text-[11px] text-muted-foreground">Close Date</p>
                <p className="mt-0.5 font-mono text-xs sm:text-sm font-bold">{selectedIpo.close_date}</p>
              </div>
              <div>
                <p className="text-[11px] text-muted-foreground">Est. Listing</p>
                <p className="mt-0.5 font-mono text-xs sm:text-sm font-bold text-blue-600 dark:text-blue-400">
                  {selectedIpo.listing_date}
                </p>
              </div>
            </div>

            {/* Subscription Category Bars */}
            <div className="rounded-xl border border-border bg-background/50 p-4 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold flex items-center gap-1.5">
                  <Coins className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                  Category Subscription Breakdown
                </span>
                <span className="font-mono font-extrabold">
                  Total: {selectedIpo.total_subscription.toFixed(2)}x
                </span>
              </div>
              <div className="space-y-2.5">
                {[
                  { label: "QIB (Institutional)", val: selectedIpo.qib_subscription, color: "bg-blue-500" },
                  { label: "NII / HNI", val: selectedIpo.nii_subscription, color: "bg-indigo-500" },
                  { label: "Retail Individual", val: selectedIpo.retail_subscription, color: "bg-sky-500" },
                ].map((cat) => {
                  const maxBar = Math.max(
                    selectedIpo.qib_subscription,
                    selectedIpo.nii_subscription,
                    selectedIpo.retail_subscription,
                    10
                  );
                  const widthPct = Math.min(100, Math.round((cat.val / maxBar) * 100));
                  return (
                    <div key={cat.label} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-muted-foreground font-medium">{cat.label}</span>
                        <span className="font-mono font-bold">{cat.val.toFixed(2)}x</span>
                      </div>
                      <div className="h-2 rounded-full bg-secondary overflow-hidden">
                        <div className={cn("h-full rounded-full", cat.color)} style={{ width: `${widthPct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Fundamentals & AI Verdict */}
            <div className="rounded-xl border border-sky-500/25 bg-sky-500/5 p-4 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-sky-700 dark:text-sky-400">
                <Sparkles className="h-4 w-4" />
                AI Verdict: {selectedIpo.ai_verdict} ({selectedIpo.should_apply || "Neutral"})
              </div>
              <p className="text-xs sm:text-sm leading-relaxed text-foreground/90">
                {selectedIpo.fundamentals_note}
              </p>
            </div>

            {/* Footer Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <Link href="/advisor">
                <Button variant="secondary" size="sm">
                  <Bot className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                  Ask AI Advisor
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Button>
              </Link>
              <Button size="sm" onClick={() => setSelectedIpo(null)}>
                Close Details
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function IPOTrackerPage() {
  return (
    <Suspense
      fallback={
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="glass-card h-56 rounded-2xl animate-pulse" />
          ))}
        </div>
      }
    >
      <IPOTrackerContent />
    </Suspense>
  );
}
