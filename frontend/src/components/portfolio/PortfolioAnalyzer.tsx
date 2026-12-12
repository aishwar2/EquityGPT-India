"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Bell,
  Briefcase,
  CalendarRange,
  Newspaper,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Upload,
  X,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { syncAccountPortfolioHistory } from "@/lib/accountPortfolioSync";
import { marketApi } from "@/lib/api";
import { calculatePortfolioRiskMetrics, getIstDate } from "@/lib/portfolioRiskMetrics";
import type { PortfolioAnalysis } from "@/lib/types";
import { cn, formatINR, formatSignedPct, ratingTone } from "@/lib/utils";
import { useAppStore, type PortfolioHistorySnapshot } from "@/store/useAppStore";

type AnalyzerTab = "holdings" | "sectors" | "monthly" | "news";
type QuickFilter = "all" | "gainers" | "losers" | "buy" | "core";
type HoldingSort = "value" | "todayBest" | "todayWorst" | "returnBest" | "weight";
type BrokerKey = "groww" | "zerodha" | "upstox" | "others";

const BROKERS: Array<{ key: BrokerKey; label: string; detail: string }> = [
  { key: "groww", label: "Groww", detail: "Broker statement" },
  { key: "zerodha", label: "Zerodha Kite", detail: "Kite statement" },
  { key: "upstox", label: "Upstox", detail: "Broker statement" },
  { key: "others", label: "Others & CDSL", detail: "CSV / CAS upload" },
];

const SECTOR_COLORS = [
  "#2563eb",
  "#059669",
  "#d97706",
  "#e11d48",
  "#7c3aed",
  "#0891b2",
  "#4f46e5",
  "#65a30d",
];

function decodeHtmlEntities(value: string): string {
  if (typeof document === "undefined") return value;
  const decoder = document.createElement("textarea");
  decoder.innerHTML = value;
  return decoder.value;
}

function istTimestamp(date: Date): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

function HoldingTradeLinks({ ticker }: { ticker: string }) {
  const symbol = encodeURIComponent(ticker.toUpperCase());
  return (
    <div className="flex items-center gap-1.5" aria-label={`${ticker} live trade actions`}>
      <Link href={`/trade?symbol=${symbol}&side=BUY`} aria-label={`Buy ${ticker}`} className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg bg-blue-600 px-2 text-xs font-bold text-white hover:bg-blue-700">B</Link>
      <Link href={`/trade?symbol=${symbol}&side=SELL`} aria-label={`Sell ${ticker}`} className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg bg-rose-600 px-2 text-xs font-bold text-white hover:bg-rose-700">S</Link>
    </div>
  );
}

function brokerLabel(value?: string): string {
  if (!value) return "";
  const normalized = value.trim().toLowerCase();
  if (normalized.includes("groww")) return "Groww";
  if (normalized.includes("zerodha") || normalized.includes("kite")) return "Zerodha";
  if (normalized.includes("upstox")) return "Upstox";
  if (normalized.includes("cdsl")) return "CDSL";
  return value;
}

function BrokerLogo({ broker, size = "small" }: { broker: BrokerKey; size?: "small" | "tile" | "large" }) {
  const containerSize = size === "large" ? "h-14 w-14" : size === "tile" ? "h-10 w-10" : "h-5 w-5";
  const iconSize = size === "large" ? "h-10 w-10" : size === "tile" ? "h-7 w-7" : "h-3.5 w-3.5";
  return (
    <span className={cn("grid shrink-0 place-items-center rounded-xl bg-slate-50", containerSize)}>
      <svg viewBox="0 0 40 40" className={iconSize} aria-hidden="true">
        {broker === "groww" && (
          <>
            <circle cx="20" cy="20" r="18" fill="#00D09C" />
            <path d="M10 24 16 18l4 4 10-10" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M25 12h5v5" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          </>
        )}
        {broker === "zerodha" && (
          <path d="M20 3 37 31H3L20 3Zm0 10L11 28h18L20 13Z" fill="#FF5722" fillRule="evenodd" />
        )}
        {broker === "upstox" && (
          <>
            <rect x="3" y="3" width="34" height="34" rx="10" fill="#5A298A" />
            <path d="M12 12v9a8 8 0 0 0 16 0v-9" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" />
          </>
        )}
        {broker === "others" && (
          <>
            <rect x="5" y="5" width="12" height="12" rx="2" fill="#334155" />
            <rect x="23" y="5" width="12" height="12" rx="2" fill="#64748b" />
            <rect x="5" y="23" width="12" height="12" rx="2" fill="#64748b" />
            <rect x="23" y="23" width="12" height="12" rx="2" fill="#334155" />
          </>
        )}
      </svg>
    </span>
  );
}

function SectorExposure({ data }: { data: PortfolioAnalysis }) {
  const sectors = data.sector_allocation;
  const totalWeight = sectors.reduce((sum, item) => sum + item.weight_pct, 0);
  const segments = sectors.map((item, index) => ({
    ...item,
    color: SECTOR_COLORS[index % SECTOR_COLORS.length],
    normalizedWeight: totalWeight > 0 ? (item.weight_pct / totalWeight) * 100 : 0,
  }));
  const [hoveredSector, setHoveredSector] = useState<string | null>(null);
  const selected = segments.find((sector) => sector.sector === hoveredSector) ?? segments[0];
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  return (
    <Card className="min-w-0">
      <CardHeader>
        <div>
          <CardTitle className="text-base">Sector Exposure ({sectors.length} Sectors)</CardTitle>
          <p className="mt-1 text-xs text-slate-500">Hover any sector bar to inspect value and concentration</p>
        </div>
        <Badge className="font-mono">Cap Limit: 35.0%</Badge>
      </CardHeader>
      {segments.length ? (
        <div className="grid gap-3 md:grid-cols-[185px_minmax(0,1fr)]">
          <div className="flex items-center justify-center">
            <svg viewBox="0 0 120 120" className="h-44 w-44 shrink-0" role="img" aria-label="Interactive sector exposure donut">
              <circle cx="60" cy="60" r={radius} fill="none" stroke="#e2e8f0" strokeWidth="15" />
              {segments.map((sector) => {
                const length = (sector.normalizedWeight / 100) * circumference;
                const currentOffset = offset;
                offset += length;
                return (
                  <circle
                    key={sector.sector}
                    cx="60"
                    cy="60"
                    r={radius}
                    fill="none"
                    stroke={sector.color}
                    strokeWidth={hoveredSector === sector.sector ? 18 : 15}
                    strokeDasharray={`${length} ${circumference - length}`}
                    strokeDashoffset={-currentOffset}
                    transform="rotate(-90 60 60)"
                    tabIndex={0}
                    role="button"
                    aria-label={`${sector.sector}: ${sector.weight_pct.toFixed(1)}%, ${formatINR(sector.value, 0)}`}
                    onMouseEnter={() => setHoveredSector(sector.sector)}
                    onMouseLeave={() => setHoveredSector(null)}
                    onFocus={() => setHoveredSector(sector.sector)}
                    onBlur={() => setHoveredSector(null)}
                    className="cursor-pointer outline-none"
                  />
                );
              })}
              <text x="60" y="48" textAnchor="middle" className="fill-slate-500 text-[6px]">{selected?.sector ?? "No holdings"}</text>
              <text x="60" y="62" textAnchor="middle" className="fill-slate-500 text-[6px]">{selected ? formatINR(selected.value, 0) : "—"}</text>
              <text x="60" y="76" textAnchor="middle" className="fill-slate-900 text-[9px] font-bold">{selected ? `${selected.weight_pct.toFixed(1)}%` : "—"}</text>
            </svg>
          </div>
          <div className="max-h-[390px] space-y-1 overflow-y-auto pr-1">
            {[...segments].sort((a, b) => b.weight_pct - a.weight_pct).map((sector) => (
              <button
                key={sector.sector}
                type="button"
                onMouseEnter={() => setHoveredSector(sector.sector)}
                onMouseLeave={() => setHoveredSector(null)}
                onFocus={() => setHoveredSector(sector.sector)}
                onBlur={() => setHoveredSector(null)}
                className={cn("w-full rounded-lg px-2 py-1.5 text-left hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-500", hoveredSector === sector.sector && "bg-slate-50")}
              >
                <span className="flex items-center gap-2 text-xs">
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: sector.color }} />
                  <span className="min-w-0 flex-1 truncate font-medium">{sector.sector}</span>
                  <span className="shrink-0 font-mono text-[10px] text-slate-500">{formatINR(sector.value, 0)}</span>
                  <span className="w-10 shrink-0 text-right font-mono font-semibold">{sector.weight_pct.toFixed(1)}%</span>
                </span>
                <span className="ml-4 mt-1 block h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <span className="block h-full rounded-full" style={{ width: `${Math.min(100, sector.weight_pct)}%`, backgroundColor: sector.color }} />
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <p className="rounded-lg border border-dashed border-slate-200 p-4 text-sm text-slate-500">Sector exposure appears when holdings are available.</p>
      )}
    </Card>
  );
}

function SectorRiskWorkspace({
  data,
  snapshots,
  userId,
}: {
  data: PortfolioAnalysis;
  snapshots: PortfolioHistorySnapshot[];
  userId: number | null;
}) {
  const history = calculatePortfolioRiskMetrics(snapshots, userId ?? -1);
  const capMap = new Map<string, number>();
  data.holdings.forEach((holding) => {
    const category = holding.market_cap_category || "Unclassified";
    capMap.set(category, (capMap.get(category) ?? 0) + holding.current_value);
  });
  const capRows = [...capMap.entries()]
    .map(([category, value]) => ({ category, value, weight: data.current_value > 0 ? value / data.current_value * 100 : 0 }))
    .sort((a, b) => b.weight - a.weight);
  const knownBeta = data.holdings.filter((holding) => typeof holding.beta === "number" && Number.isFinite(holding.beta));
  const betaWeight = knownBeta.reduce((sum, holding) => sum + holding.current_value, 0);
  const beta = betaWeight > 0 ? knownBeta.reduce((sum, holding) => sum + holding.current_value * (holding.beta ?? 0), 0) / betaWeight : null;
  const maxHolding = [...data.holdings].sort((a, b) => b.current_value - a.current_value)[0];
  const maxHoldingWeight = maxHolding && data.current_value > 0 ? maxHolding.current_value / data.current_value * 100 : 0;
  const maxSector = [...data.sector_allocation].sort((a, b) => b.weight_pct - a.weight_pct)[0];
  const equalSectorWeight = data.sector_allocation.length ? 100 / data.sector_allocation.length : 0;
  const overweight = data.sector_allocation.filter((sector) => sector.weight_pct > equalSectorWeight + 10);
  const underweight = data.sector_allocation.filter((sector) => sector.weight_pct < equalSectorWeight - 10);
  const stockBreach = maxHoldingWeight > 25;
  const sectorBreach = (maxSector?.weight_pct ?? 0) > 35;
  const balanced = !stockBreach && !sectorBreach;

  return (
    <div className="grid gap-3 xl:grid-cols-12">
      <div className="xl:col-span-7">
        <SectorExposure data={data} />
      </div>
      <div className="space-y-3 xl:col-span-5">
        <Card className="space-y-3">
          <CardHeader className="mb-0">
            <div><CardTitle className="text-sm">Market-Cap Allocation</CardTitle><p className="mt-1 text-xs text-slate-500">By current portfolio value</p></div>
            <span className="font-mono text-xs text-slate-500">{formatINR(data.current_value, 0)}</span>
          </CardHeader>
          {capRows.length ? (
            <>
              <div className="flex h-3 overflow-hidden rounded-full bg-slate-100">
                {capRows.map((row, index) => <span key={row.category} style={{ width: `${row.weight}%`, backgroundColor: SECTOR_COLORS[index % SECTOR_COLORS.length] }} title={`${row.category} ${row.weight.toFixed(1)}%`} />)}
              </div>
              <div className="space-y-2">
                {capRows.map((row, index) => (
                  <div key={row.category} className="flex items-center gap-2 text-xs">
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: SECTOR_COLORS[index % SECTOR_COLORS.length] }} />
                    <span className="min-w-0 flex-1 truncate">{row.category}</span>
                    <span className="font-mono">{row.weight.toFixed(1)}%</span>
                    <span className="w-24 text-right font-mono text-slate-500">{formatINR(row.value, 0)}</span>
                  </div>
                ))}
              </div>
              {capRows[0] && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] leading-relaxed text-amber-800">
                  Concentration note: {capRows[0].weight.toFixed(1)}% {capRows[0].category} exposure{beta === null ? "." : `; weighted beta is ${beta.toFixed(2)}.`}
                </p>
              )}
            </>
          ) : <p className="text-xs text-slate-500">Market-cap data is unavailable.</p>}
        </Card>

        <Card className="space-y-3">
          <CardHeader className="mb-0">
            <div><CardTitle className="text-sm">Overexposure &amp; Rebalance Diagnostics</CardTitle><p className="mt-1 text-xs text-slate-500">Concentration checks from current holdings</p></div>
            <Badge className={balanced ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-rose-200 bg-rose-50 text-rose-700"}>{balanced ? "Healthy" : "Review"}</Badge>
          </CardHeader>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
              <p className="text-[11px] text-slate-500">Overweight (&gt; +10%)</p>
              <p className="mt-1 text-xs font-semibold">{overweight.length ? overweight.map((item) => `${item.sector} ${item.weight_pct.toFixed(1)}%`).join(", ") : "None detected"}</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
              <p className="text-[11px] text-slate-500">Underweight (&lt; -10%)</p>
              <p className="mt-1 text-xs font-semibold">{underweight.length ? underweight.map((item) => `${item.sector} ${item.weight_pct.toFixed(1)}%`).join(", ") : "None detected"}</p>
            </div>
          </div>
          <div className={cn("flex items-start gap-2 rounded-lg border p-2.5 text-[11px] leading-relaxed", balanced ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-800")}>
            {balanced ? <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />}
            <p>
              {maxHolding ? `Largest position ${maxHolding.ticker} at ${maxHoldingWeight.toFixed(1)}% ${stockBreach ? "exceeds" : "is below"} the 25% stock ceiling` : "No stock concentration data"}
              {maxSector ? `; largest sector ${maxSector.sector} at ${maxSector.weight_pct.toFixed(1)}% ${sectorBreach ? "exceeds" : "is below"} the 35% sector cap.` : "."}
            </p>
          </div>
          <div className="grid grid-cols-3 gap-2 border-t border-slate-100 pt-2 text-center">
            <div className="rounded-lg bg-slate-50 p-2"><p className="text-[10px] text-slate-500">Max Drawdown</p><p className="mt-1 font-mono text-xs font-bold">{history.maxDrawdownPct === null ? "—" : `-${history.maxDrawdownPct.toFixed(1)}%`}</p></div>
            <div className="rounded-lg bg-slate-50 p-2"><p className="text-[10px] text-slate-500">Sharpe Ratio</p><p className="mt-1 font-mono text-xs font-bold">{history.sharpeRatio === null ? `${history.observationCount}/20 days` : history.sharpeRatio.toFixed(2)}</p></div>
            <div className="rounded-lg bg-slate-50 p-2"><p className="text-[10px] text-slate-500">Annual Range</p><p className="mt-1 font-mono text-xs font-bold">{history.historicalAnnualReturnRange ? `${history.historicalAnnualReturnRange[0].toFixed(1)}–${history.historicalAnnualReturnRange[1].toFixed(1)}%` : "Building"}</p></div>
          </div>
          <p className="text-[10px] leading-relaxed text-slate-500">Diagnostics only, not investment advice. Risk history builds from daily portfolio snapshots.</p>
        </Card>
      </div>
    </div>
  );
}

export default function PortfolioAnalyzer() {
  const { user } = useAppStore();
  const recordPortfolioSnapshot = useAppStore((state) => state.recordPortfolioSnapshot);
  const portfolioHistorySnapshots = useAppStore((state) => state.portfolioHistorySnapshots);
  const [data, setData] = useState<PortfolioAnalysis | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [analyzingCsv, setAnalyzingCsv] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [activeTab, setActiveTab] = useState<AnalyzerTab>("holdings");
  const [showImportModal, setShowImportModal] = useState(false);
  const [selectedBroker, setSelectedBroker] = useState<BrokerKey>("groww");
  const [csvText, setCsvText] = useState("");
  const [holdingSearch, setHoldingSearch] = useState("");
  const [quickFilter, setQuickFilter] = useState<QuickFilter>("all");
  const [holdingSort, setHoldingSort] = useState<HoldingSort>("value");
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);
  const [alertsEnabled, setAlertsEnabled] = useState(false);
  const [alertEmail, setAlertEmail] = useState("");
  const [alertTime, setAlertTime] = useState("15:45");
  const [savingAlerts, setSavingAlerts] = useState(false);
  const [sendingMail, setSendingMail] = useState(false);
  const [mailNotice, setMailNotice] = useState<string | null>(null);
  const [mailError, setMailError] = useState<string | null>(null);
  const [mailPreview, setMailPreview] = useState<string | null>(null);
  function updatePortfolio(result: PortfolioAnalysis) {
    setData(result);
    setLastUpdated(new Date());
    window.dispatchEvent(new CustomEvent("marketmitra:portfolio-news-count", {
      detail: result.news_alerts?.length ?? 0,
    }));
    if (user?.id && result.current_value > 0) {
      const snapshot = {
        userId: user.id,
        date: getIstDate(),
        currentValue: result.current_value,
        investedAmount: result.total_invested,
        holdings: result.holdings.map((holding) => ({
          ticker: holding.ticker,
          cmp: holding.cmp,
          currentValue: holding.current_value,
          quantity: holding.quantity,
        })),
      };
      recordPortfolioSnapshot(snapshot);
      void syncAccountPortfolioHistory(user.id, snapshot).catch((syncError) => {
        setError(syncError instanceof Error ? `Portfolio history sync failed: ${syncError.message}` : "Portfolio history sync failed.");
      });
    }
  }

  async function loadPortfolio() {
    setLoading(true);
    try {
      const [portfolio, alerts] = await Promise.all([
        marketApi.getPortfolio(),
        marketApi.getWatchlistAlerts().catch(() => null),
      ]);
      updatePortfolio(portfolio);
      if (alerts) {
        setAlertsEnabled(alerts.eod_alerts_enabled);
        setAlertEmail(alerts.alert_email || (user?.email?.includes("@") ? user.email : ""));
        setAlertTime(alerts.alert_send_time_ist || "15:45");
      } else if (user?.email?.includes("@")) {
        setAlertEmail(user.email);
      }
      setError(null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Failed to load portfolio.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadPortfolio();
    // Load once for the signed-in account; manual refreshes use the Sync action.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("tab") === "news") {
      setActiveTab("news");
    }
  }, []);

  async function handleSyncPortfolio() {
    setError(null);
    setSyncing(true);
    try {
      updatePortfolio(await marketApi.syncPortfolio());
    } catch (syncError) {
      setError(syncError instanceof Error ? syncError.message : "Failed to refresh portfolio prices.");
    } finally {
      setSyncing(false);
    }
  }

  async function handleCsvUpload(text: string) {
    if (!text.trim()) {
      setError("Choose a broker statement or paste CSV data first.");
      return;
    }
    setError(null);
    setAnalyzingCsv(true);
    try {
      updatePortfolio(await marketApi.uploadPortfolioCsv(text));
      setCsvText("");
      setShowImportModal(false);
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "The statement could not be imported.");
    } finally {
      setAnalyzingCsv(false);
    }
  }

  async function handleFileSelect(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) await handleCsvUpload(await file.text());
  }

  async function handleSaveAlerts(event: React.FormEvent) {
    event.preventDefault();
    setSavingAlerts(true);
    setMailError(null);
    setMailNotice(null);
    try {
      const result = await marketApi.updateWatchlistAlerts({
        eod_alerts_enabled: alertsEnabled,
        alert_email: alertEmail.trim(),
        alert_send_time_ist: alertTime,
      });
      setAlertsEnabled(result.eod_alerts_enabled);
      setAlertEmail(result.alert_email);
      setAlertTime(result.alert_send_time_ist);
      setMailNotice(result.eod_alerts_enabled
        ? `Daily portfolio, watchlist, market-mover and news alerts are enabled for ${result.alert_email} at ${result.alert_send_time_ist} IST.`
        : "Daily mail alerts are paused.");
    } catch (saveError) {
      setMailError(saveError instanceof Error ? saveError.message : "Failed to save alert settings.");
    } finally {
      setSavingAlerts(false);
    }
  }

  async function handleSendMail() {
    setSendingMail(true);
    setMailError(null);
    setMailNotice(null);
    setMailPreview(null);
    try {
      const result = await marketApi.sendPortfolioAlertNow(alertEmail.trim() || undefined);
      setMailPreview(result.preview_text);
      setMailNotice(result.delivery === "smtp"
        ? `Portfolio, market-mover and news digest sent to ${result.recipient_email} (${result.news_count} news alerts).`
        : `Portfolio and news digest generated in preview for ${result.recipient_email}.`);
    } catch (sendError) {
      setMailError(sendError instanceof Error ? sendError.message : "Failed to send portfolio alerts.");
    } finally {
      setSendingMail(false);
    }
  }

  const holdings = useMemo(() => data?.holdings ?? [], [data?.holdings]);
  const monthlyList = useMemo(() => data?.monthly_pnl ?? [], [data?.monthly_pnl]);
  const newsAlerts = data?.news_alerts ?? [];
  const uniqueSectors = useMemo(
    () => new Set(holdings.map((holding) => holding.sector).filter(Boolean)),
    [holdings]
  );
  const maxHolding = [...holdings].sort((a, b) => b.current_value - a.current_value)[0];
  const largestSector = [...(data?.sector_allocation ?? [])].sort((a, b) => b.weight_pct - a.weight_pct)[0];
  const biggestIntradayMove = [...holdings].sort(
    (a, b) => Math.abs(b.day_pnl ?? 0) - Math.abs(a.day_pnl ?? 0)
  )[0];
  const topContributor = [...holdings].sort((a, b) => b.pnl - a.pnl)[0];
  const healthScore = data
    ? Math.round(Math.max(0, Math.min(100, data.diversification_score * 0.65 + (100 - data.risk_score) * 0.35)))
    : 0;
  const betaHoldings = holdings.filter((holding) => typeof holding.beta === "number" && Number.isFinite(holding.beta));
  const betaValue = betaHoldings.length
    ? betaHoldings.reduce((sum, holding) => sum + holding.current_value * (holding.beta ?? 0), 0) /
      (betaHoldings.reduce((sum, holding) => sum + holding.current_value, 0) || 1)
    : null;
  const returnMultiple = data && data.total_invested > 0 ? data.current_value / data.total_invested : null;
  const connectedSources = [...new Set(holdings.map((holding) => brokerLabel(holding.broker)).filter(Boolean))];

  const quickFilterCounts = useMemo(() => ({
    all: holdings.length,
    gainers: holdings.filter((holding) => (holding.day_pnl ?? 0) > 0).length,
    losers: holdings.filter((holding) => (holding.day_pnl ?? 0) < 0).length,
    buy: holdings.filter((holding) => /buy/i.test(holding.ai_rating)).length,
    core: holdings.filter((holding) => holding.current_value > 0 && data && holding.current_value / data.current_value * 100 > 10).length,
  }), [data, holdings]);

  const filteredHoldings = useMemo(() => {
    const query = holdingSearch.trim().toLowerCase();
    const filtered = holdings.filter((holding) => {
      const queryMatches = !query ||
        holding.ticker.toLowerCase().includes(query) ||
        holding.name.toLowerCase().includes(query) ||
        holding.sector.toLowerCase().includes(query);
      const filterMatches =
        quickFilter === "all" ||
        (quickFilter === "gainers" && (holding.day_pnl ?? 0) > 0) ||
        (quickFilter === "losers" && (holding.day_pnl ?? 0) < 0) ||
        (quickFilter === "buy" && /buy/i.test(holding.ai_rating)) ||
        (quickFilter === "core" && Boolean(data?.current_value) && holding.current_value / (data?.current_value ?? 1) * 100 > 10);
      return queryMatches && filterMatches;
    });
    return filtered.sort((a, b) => {
      if (holdingSort === "todayBest") return (b.day_pnl_pct ?? 0) - (a.day_pnl_pct ?? 0);
      if (holdingSort === "todayWorst") return (a.day_pnl_pct ?? 0) - (b.day_pnl_pct ?? 0);
      if (holdingSort === "returnBest") return b.pnl_pct - a.pnl_pct;
      if (holdingSort === "weight") return b.current_value - a.current_value;
      return b.current_value - a.current_value;
    });
  }, [data?.current_value, holdingSearch, holdingSort, holdings, quickFilter]);

  const filteredValue = filteredHoldings.reduce((sum, holding) => sum + holding.current_value, 0);
  const filteredTodayPnl = filteredHoldings.reduce((sum, holding) => sum + (holding.day_pnl ?? 0), 0);
  const activeMonth = monthlyList.find((month) => month.month === selectedMonth) ?? monthlyList[monthlyList.length - 1];
  const maxMonthlyPnl = Math.max(1, ...monthlyList.map((month) => Math.abs(month.net_pnl)));
  const tabItems: Array<{ key: AnalyzerTab; label: string; count?: number }> = [
    { key: "holdings", label: "Holdings Breakdown", count: holdings.length },
    { key: "sectors", label: "Sector & Risk Intelligence" },
    { key: "monthly", label: "Monthly P&L & Ledger", count: monthlyList.length },
    { key: "news", label: "News & EOD Alerts", count: newsAlerts.length },
  ];

  return (
    <div className="space-y-4 pb-8">
      <div className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:p-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">Portfolio Analyzer</h1>
            {data && (
              <Badge className="border-blue-200 bg-blue-50 text-blue-700">
                {holdings.length} holdings · {uniqueSectors.size} sectors
              </Badge>
            )}
          </div>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">
            Real-time valuation, risk concentration diagnostics, and month-over-month realized/unrealized P&amp;L.
            {lastUpdated && <span className="ml-1 text-xs">Updated {istTimestamp(lastUpdated)} IST</span>}
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:min-w-[280px] sm:flex-row sm:items-center">
          <div className={cn("rounded-xl border px-3 py-2 text-[11px] font-semibold", connectedSources.length ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-slate-200 bg-slate-50 text-slate-500")}>
            <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-emerald-500" />
            {connectedSources.length ? `Synced: ${connectedSources.join(" · ")}` : `${holdings.length} live positions`}
          </div>
          <Button type="button" onClick={() => setShowImportModal(true)} className="h-11 flex-1 justify-center text-xs sm:min-w-[260px]">
            <span className="mr-1 flex items-center gap-1">
              {BROKERS.map((broker) => (
                <span key={broker.key} className="grid h-6 w-6 place-items-center rounded-full border border-white bg-white">
                  <BrokerLogo broker={broker.key} />
                </span>
              ))}
            </span>
            Import holdings
          </Button>
        </div>
      </div>

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-700">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {data && !loading && (
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
          <Card className="border-blue-200 bg-white p-3.5">
            <p className="text-xs font-medium text-slate-500">Current valuation</p>
            <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900">{formatINR(data.current_value, 0)}</p>
            <div className="mt-2 flex items-center justify-between gap-2 text-xs">
              <span className={cn("font-mono font-semibold", data.total_pnl_pct >= 0 ? "text-emerald-700" : "text-rose-700")}>{formatSignedPct(data.total_pnl_pct)}</span>
              <span className="text-slate-500">Invested {formatINR(data.total_invested, 0)}</span>
            </div>
          </Card>
          <Card className="p-3.5">
            <p className="text-xs font-medium text-slate-500">Today&apos;s P&amp;L</p>
            <p className={cn("mt-1 font-mono text-lg font-bold tabular-nums", data.day_pnl >= 0 ? "text-emerald-700" : "text-rose-700")}>
              {data.day_pnl >= 0 ? "+" : ""}{formatINR(data.day_pnl, 0)}
            </p>
            <p className={cn("mt-1 text-xs font-mono", data.day_pnl_pct >= 0 ? "text-emerald-700" : "text-rose-700")}>{formatSignedPct(data.day_pnl_pct)} today</p>
            <p className="mt-1 truncate text-[11px] text-slate-500">
              {biggestIntradayMove ? `${(biggestIntradayMove.day_pnl ?? 0) >= 0 ? "Mover" : "Drag"} · ${biggestIntradayMove.ticker}` : "No intraday mover"}
            </p>
          </Card>
          <Card className="p-3.5">
            <p className="text-xs font-medium text-slate-500">Total net gain</p>
            <p className={cn("mt-1 font-mono text-lg font-bold tabular-nums", data.total_pnl >= 0 ? "text-emerald-700" : "text-rose-700")}>
              {data.total_pnl >= 0 ? "+" : ""}{formatINR(data.total_pnl, 0)}
            </p>
            <p className="mt-1 text-xs font-mono text-slate-500">{returnMultiple === null ? "—" : `${returnMultiple.toFixed(2)}× invested`}</p>
            <p className="mt-1 truncate text-[11px] text-slate-500">{topContributor ? `Top contributor · ${topContributor.ticker}` : "No contributors"}</p>
          </Card>
          <Card className="p-3.5">
            <p className="text-xs font-medium text-slate-500">Health &amp; diversity</p>
            <p className="mt-1 font-mono text-lg font-bold tabular-nums text-blue-700">{healthScore} / 100</p>
            <p className="mt-1 text-xs text-slate-500">{data.diversification_score.toFixed(1)} diversity · {betaValue === null ? "Beta —" : `Beta ${betaValue.toFixed(2)}`}</p>
            <p className="mt-1 text-[11px] font-semibold text-slate-600">{healthScore >= 70 ? "Balanced" : healthScore >= 45 ? "Needs attention" : "High risk"}</p>
          </Card>
          <Card className="p-3.5">
            <p className="text-xs font-medium text-slate-500">Risk &amp; concentration</p>
            <p className="mt-1 font-mono text-lg font-bold tabular-nums text-amber-700">{data.risk_score.toFixed(1)} / 100</p>
            <p className="mt-1 text-xs text-slate-500">{data.risk_level} risk</p>
            <p className="mt-1 truncate text-[11px] text-slate-500">
              {maxHolding ? `${maxHolding.ticker} · ${(maxHolding.current_value / (data.current_value || 1) * 100).toFixed(1)}% / 25% stock cap` : "No concentration"}
              {largestSector ? ` · ${largestSector.sector} ${largestSector.weight_pct.toFixed(1)}%` : ""}
            </p>
          </Card>
        </div>
      )}

      <div className="flex flex-col justify-between gap-2 border-b border-slate-200 sm:flex-row sm:items-center">
        <nav aria-label="Portfolio analytics" className="flex gap-1 overflow-x-auto">
          {tabItems.map((tab) => (
            <button
              key={tab.key}
              type="button"
              aria-current={activeTab === tab.key ? "page" : undefined}
              onClick={() => setActiveTab(tab.key)}
              className={cn(
                "flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-3 text-xs font-semibold transition-colors sm:text-sm",
                activeTab === tab.key ? "border-blue-600 text-blue-700" : "border-transparent text-slate-500 hover:text-slate-800"
              )}
            >
              {tab.key === "news" && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />}
              {tab.label}
              {tab.key === "sectors" && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">Deduplicated</span>}
              {tab.count !== undefined && <span className={cn("rounded-full px-1.5 py-0.5 text-[10px]", activeTab === tab.key ? "bg-blue-100 text-blue-700" : "bg-slate-100")}>{tab.count}</span>}
            </button>
          ))}
        </nav>
        <div className="flex shrink-0 items-center gap-2 pb-2 text-[11px] text-slate-500 sm:pb-0">
          Auto EOD Digest
          <Badge className={alertsEnabled ? "border-emerald-200 bg-emerald-50 text-emerald-700" : ""}>{alertsEnabled ? `${alertTime} IST Active` : "Paused"}</Badge>
        </div>
      </div>

      {loading && <div className="h-72 animate-pulse rounded-2xl border border-slate-200 bg-white" />}

      {data && !loading && activeTab === "holdings" && (
        <>
        <Card className="flex flex-col justify-between gap-3 border-slate-200 bg-white p-3 sm:flex-row sm:items-center sm:p-4">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-slate-900">Import holdings from Groww, Zerodha, Upstox &amp; Others</h2>
            <p className="mt-1 text-xs text-slate-500">Choose your broker or upload a CDSL CAS statement. Each source is listed separately.</p>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {BROKERS.map((broker) => (
              <button
                key={broker.key}
                type="button"
                onClick={() => { setSelectedBroker(broker.key); setShowImportModal(true); }}
                className="flex min-w-[132px] items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-left transition-colors hover:border-blue-300 hover:bg-blue-50 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <BrokerLogo broker={broker.key} size="tile" />
                <span className="min-w-0">
                  <span className="block truncate text-xs font-bold text-slate-800">{broker.label}</span>
                  <span className="block truncate text-[10px] text-slate-500">{broker.detail}</span>
                </span>
              </button>
            ))}
          </div>
        </Card>
        <Card className="space-y-4 border-slate-200 bg-white p-3 sm:p-5">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-base font-bold text-slate-900">Holdings Breakdown</h2>
              <p className="text-xs text-slate-500">Live positions from your connected portfolio or broker statement</p>
            </div>
            <label className="relative block w-full sm:max-w-xs">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input value={holdingSearch} onChange={(event) => setHoldingSearch(event.target.value)} placeholder="Search ticker, company, sector" className="pl-9" />
            </label>
          </div>

          <div className="flex flex-col justify-between gap-2 lg:flex-row lg:items-center">
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {([
                ["all", "All"],
                ["gainers", "Today Gainers"],
                ["losers", "Today Losers"],
                ["buy", "AI Buy Rated"],
                ["core", "Core >10%"],
              ] as Array<[QuickFilter, string]>).map(([key, label]) => (
                <button key={key} type="button" aria-pressed={quickFilter === key} onClick={() => setQuickFilter(key)}
                  className={cn("shrink-0 rounded-lg border px-2.5 py-1.5 text-xs font-semibold", quickFilter === key ? "border-blue-600 bg-blue-600 text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50")}>
                  {label} <span className="ml-1 opacity-75">{quickFilterCounts[key]}</span>
                </button>
              ))}
            </div>
            <label className="flex shrink-0 items-center gap-2 text-xs text-slate-500">
              Sort
              <select value={holdingSort} onChange={(event) => setHoldingSort(event.target.value as HoldingSort)} className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700">
                <option value="value">Value (high → low)</option>
                <option value="todayBest">Today % (best)</option>
                <option value="todayWorst">Today % (worst)</option>
                <option value="returnBest">Total return % (best)</option>
                <option value="weight">Portfolio weight</option>
              </select>
            </label>
          </div>

          {!filteredHoldings.length ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center">
              <Briefcase className="mx-auto h-6 w-6 text-slate-400" />
              <p className="mt-2 text-sm font-semibold text-slate-700">{holdings.length ? "No holdings match these filters" : "No portfolio holdings yet"}</p>
              <p className="mt-1 text-xs text-slate-500">Import a broker statement or refresh your connected portfolio to get started.</p>
              {!holdings.length && <Button type="button" size="sm" className="mt-3" onClick={() => setShowImportModal(true)}>Import holdings</Button>}
            </div>
          ) : (
            <>
              <div className="space-y-2 md:hidden">
                {filteredHoldings.map((holding) => {
                  const weight = data.current_value > 0 ? (holding.current_value / data.current_value) * 100 : 0;
                  const isBuy = /buy/i.test(holding.ai_rating);
                  return (
                    <article key={holding.ticker} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Link href={`/analysis?ticker=${encodeURIComponent(holding.ticker)}`} className="font-mono text-base font-bold text-slate-900">{holding.ticker}</Link>
                            {holding.broker && <Badge className="border-slate-200 bg-white text-[10px]">{brokerLabel(holding.broker)}</Badge>}
                            <Badge className={cn("text-[10px]", isBuy ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-amber-200 bg-amber-50 text-amber-700")}>{isBuy ? "Buy" : "Hold"}</Badge>
                          </div>
                          <p className="mt-1 truncate text-sm text-slate-500">{holding.name} · {holding.sector}</p>
                        </div>
                        <p className="shrink-0 text-right font-mono text-base font-bold text-slate-900">{formatINR(holding.current_value, 0)}<span className="block text-xs font-normal text-slate-500">Value</span></p>
                      </div>
                      <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
                        <div><p className="text-slate-500">Qty · Avg Buy</p><p className="font-mono font-semibold">{holding.quantity} · {formatINR(holding.buy_price, 2)}</p></div>
                        <div><p className="text-slate-500">CMP</p><p className="font-mono font-semibold">{formatINR(holding.cmp, 2)}</p></div>
                        <div><p className="text-slate-500">Today&apos;s P&amp;L</p><p className={cn("font-mono font-semibold", (holding.day_pnl ?? 0) >= 0 ? "text-emerald-700" : "text-rose-700")}>{(holding.day_pnl ?? 0) >= 0 ? "+" : ""}{formatINR(holding.day_pnl ?? 0, 0)} · {formatSignedPct(holding.day_pnl_pct ?? 0)}</p></div>
                        <div><p className="text-slate-500">Total P&amp;L</p><p className={cn("font-mono font-semibold", holding.pnl >= 0 ? "text-emerald-700" : "text-rose-700")}>{holding.pnl >= 0 ? "+" : ""}{formatINR(holding.pnl, 0)} · {formatSignedPct(holding.pnl_pct)}</p></div>
                      </div>
                      <div className="mt-2 flex items-center gap-2">
                        <span className="w-16 shrink-0 text-xs font-mono text-slate-500">{weight.toFixed(1)}%</span>
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-label={`${holding.ticker} portfolio weight`} aria-valuenow={weight} aria-valuemin={0} aria-valuemax={25}>
                          <div className="h-full rounded-full bg-blue-600" style={{ width: `${Math.min(100, weight / 25 * 100)}%` }} />
                        </div>
                      </div>
                      <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-200 pt-3">
                        <span className="text-xs text-slate-500">Live order</span>
                        <HoldingTradeLinks ticker={holding.ticker} />
                      </div>
                    </article>
                  );
                })}
              </div>

              <div className="hidden overflow-x-auto md:block">
                <table className="w-full min-w-[1320px] border-collapse text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <tr className="border-y border-slate-200">
                      <th className="px-3 py-3">Stock &amp; Sector</th><th className="px-3 py-3 text-right">Qty</th><th className="px-3 py-3 text-right">Avg Buy</th><th className="px-3 py-3 text-right">CMP</th><th className="px-3 py-3 text-right">Today&apos;s P&amp;L</th><th className="px-3 py-3 text-right">Total P&amp;L</th><th className="px-3 py-3 text-right">Current Value</th><th className="px-3 py-3 text-right">Weight</th><th className="px-3 py-3 text-right">AI Signal</th><th className="px-3 py-3 text-right">Trade</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredHoldings.map((holding) => {
                      const weight = data.current_value > 0 ? (holding.current_value / data.current_value) * 100 : 0;
                      const isBuy = /buy/i.test(holding.ai_rating);
                      return (
                        <tr key={holding.ticker} className="hover:bg-slate-50">
                          <td className="max-w-[240px] px-3 py-4">
                            <div className="flex items-center gap-1.5">
                              <Link href={`/analysis?ticker=${encodeURIComponent(holding.ticker)}`} className="font-mono text-base font-bold text-slate-900 hover:text-blue-700">{holding.ticker}</Link>
                              {holding.broker && <Badge className="border-slate-200 bg-white px-1.5 text-xs">{brokerLabel(holding.broker)}</Badge>}
                            </div>
                            <p className="truncate text-sm text-slate-500">{holding.name} · {holding.sector}</p>
                          </td>
                          <td className="num-tabular px-3 py-4 text-right font-mono">{holding.quantity}</td>
                          <td className="num-tabular px-3 py-4 text-right font-mono">{formatINR(holding.buy_price, 2)}</td>
                          <td className="num-tabular px-3 py-4 text-right font-mono font-semibold">{formatINR(holding.cmp, 2)}</td>
                          <td className={cn("num-tabular px-3 py-4 text-right font-mono", (holding.day_pnl ?? 0) >= 0 ? "text-emerald-700" : "text-rose-700")}>
                            <strong>{(holding.day_pnl ?? 0) >= 0 ? "+" : ""}{formatINR(holding.day_pnl ?? 0, 0)}</strong><span className="block text-xs">{formatSignedPct(holding.day_pnl_pct ?? 0)}</span>
                          </td>
                          <td className={cn("num-tabular px-3 py-4 text-right font-mono", holding.pnl >= 0 ? "text-emerald-700" : "text-rose-700")}>
                            <strong>{holding.pnl >= 0 ? "+" : ""}{formatINR(holding.pnl, 0)}</strong><span className="block text-xs">{formatSignedPct(holding.pnl_pct)}</span>
                          </td>
                          <td className="num-tabular px-3 py-4 text-right font-mono font-bold">{formatINR(holding.current_value, 0)}</td>
                          <td className="px-3 py-4">
                            <div className="flex items-center justify-end gap-2">
                              <span className="num-tabular w-10 text-right font-mono">{weight.toFixed(1)}%</span>
                              <div
                                className="h-1.5 w-14 shrink-0 overflow-hidden rounded-full bg-slate-200"
                                role="progressbar"
                                aria-label={`${holding.ticker} portfolio weight`}
                                aria-valuenow={weight}
                                aria-valuemin={0}
                                aria-valuemax={25}
                                title={`${weight.toFixed(1)}% of portfolio · ${Math.min(100, weight / 25 * 100).toFixed(0)}% of 25% ceiling`}
                              >
                                <div className="h-full rounded-full bg-blue-600" style={{ width: `${Math.min(100, weight / 25 * 100)}%` }} />
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-4 text-right"><Badge className={cn(isBuy ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-amber-200 bg-amber-50 text-amber-700")}>{isBuy ? "Buy" : "Hold"}</Badge></td>
                          <td className="px-3 py-3"><HoldingTradeLinks ticker={holding.ticker} /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap justify-between gap-2 border-t border-slate-200 pt-3 text-xs text-slate-500">
                <span>Showing {filteredHoldings.length} of {holdings.length} equity positions</span>
                <span className="font-mono">Filtered value {formatINR(filteredValue, 0)} · Today {filteredTodayPnl >= 0 ? "+" : ""}{formatINR(filteredTodayPnl, 0)}</span>
              </div>
            </>
          )}
        </Card>
        </>
      )}

      {data && !loading && activeTab === "sectors" && (
        <SectorRiskWorkspace data={data} snapshots={portfolioHistorySnapshots} userId={user?.id ?? null} />
      )}

      {data && !loading && activeTab === "monthly" && (
        <div className="grid gap-3 xl:grid-cols-[minmax(0,1.8fr)_minmax(280px,0.8fr)]">
          <Card className="min-w-0">
            <CardHeader>
              <div className="flex items-center gap-2">
                <CalendarRange className="h-4 w-4 text-blue-600" />
                <div><CardTitle className="text-base">Monthly P&amp;L trajectory</CardTitle><p className="mt-1 text-xs text-slate-500">Select a month to inspect its ledger</p></div>
              </div>
              <Badge>{monthlyList.length} periods</Badge>
            </CardHeader>
            {monthlyList.length ? (
              <div className="grid auto-cols-[64px] grid-flow-col gap-2 overflow-x-auto pb-2">
                {monthlyList.map((month) => {
                  const positive = month.net_pnl >= 0;
                  const height = Math.max(4, Math.abs(month.net_pnl) / maxMonthlyPnl * 48);
                  return (
                    <button key={month.month} type="button" title={`${month.month}: ${formatINR(month.net_pnl, 0)}`} aria-pressed={(activeMonth?.month) === month.month} onClick={() => setSelectedMonth(month.month)}
                      className={cn("flex min-w-0 flex-col items-center gap-1 rounded-lg px-1 py-2 text-[10px]", activeMonth?.month === month.month ? "bg-blue-50 ring-1 ring-blue-300" : "hover:bg-slate-50")}>
                      <span className="h-4 w-full truncate text-center font-mono text-[9px] text-slate-500">{formatINR(month.net_pnl, 0)}</span>
                      <span className="relative block h-36 w-full">
                        <span className="absolute inset-x-0 top-1/2 border-t border-dashed border-slate-300" />
                        <span className={cn("absolute left-1/2 w-6 -translate-x-1/2 rounded-sm", positive ? "bg-emerald-500" : "bg-rose-500")} style={positive ? { bottom: "50%", height: `${height}%` } : { top: "50%", height: `${height}%` }} />
                      </span>
                      <span className="w-full truncate text-center font-medium text-slate-600">{month.month}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500">Monthly history will appear when portfolio snapshots are available.</p>
            )}
          </Card>
          <Card className="space-y-4">
            <CardHeader className="mb-0"><CardTitle className="text-base">Monthly P&amp;L ledger</CardTitle></CardHeader>
            {activeMonth ? (
              <>
                <div><p className="text-xs text-slate-500">Selected period</p><p className="mt-1 text-lg font-bold">{activeMonth.month}</p></div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3"><p className="text-xs text-slate-500">Portfolio valuation</p><p className="mt-1 font-mono text-lg font-bold">{formatINR(activeMonth.portfolio_value, 0)}</p></div>
                <div className={cn("rounded-xl p-3", activeMonth.net_pnl >= 0 ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-800")}>
                  <p className="text-xs">Net monthly P&amp;L</p><p className="mt-1 font-mono text-xl font-bold">{activeMonth.net_pnl >= 0 ? "+" : ""}{formatINR(activeMonth.net_pnl, 0)}</p>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs"><div className="rounded-lg bg-emerald-50 p-2 text-emerald-800">Profit <strong className="block font-mono">{formatINR(activeMonth.profit, 0)}</strong></div><div className="rounded-lg bg-rose-50 p-2 text-rose-800">Loss <strong className="block font-mono">{formatINR(activeMonth.loss, 0)}</strong></div></div>
              </>
            ) : <p className="text-sm text-slate-500">No monthly ledger entries yet.</p>}
          </Card>
        </div>
      )}

      {data && !loading && activeTab === "news" && (
        <div className="grid gap-3 xl:grid-cols-[minmax(0,1.4fr)_minmax(320px,0.8fr)]">
          <Card className="min-w-0">
            <CardHeader>
              <div className="flex items-center gap-2"><Newspaper className="h-4 w-4 text-blue-600" /><div><CardTitle className="text-base">Portfolio news &amp; EOD alerts</CardTitle><p className="mt-1 text-xs text-slate-500">News matched to your current holdings and their portfolio weight</p></div></div>
              <Badge>{newsAlerts.length} alerts</Badge>
            </CardHeader>
            <div className="max-h-[70vh] space-y-2 overflow-y-auto pr-1">
              {newsAlerts.length ? newsAlerts.map((item) => {
                const matched = [...new Set(item.matched_tickers ?? [])];
                const combinedWeight = matched.reduce((sum, ticker) => {
                  const holding = holdings.find((entry) => entry.ticker.toUpperCase() === ticker.toUpperCase());
                  return sum + (holding && data.current_value > 0 ? holding.current_value / data.current_value * 100 : 0);
                }, 0);
                return (
                  <article key={item.id} className="rounded-xl border border-slate-200 bg-white p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone={ratingTone(item.sentiment)}>{item.sentiment}</Badge>
                        {item.matched_scope && <Badge className="border-blue-200 bg-blue-50 text-blue-700">{item.matched_scope}</Badge>}
                        {matched.map((ticker) => <Link key={ticker} href={`/analysis?ticker=${encodeURIComponent(ticker)}`} className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-bold">{ticker}</Link>)}
                        {matched.length > 0 && <span className="text-[10px] font-semibold text-slate-500">Combined weight {combinedWeight.toFixed(1)}%</span>}
                      </div>
                      <span className="text-[10px] text-slate-500">{item.source}</span>
                    </div>
                    <a href={item.url} target="_blank" rel="noopener noreferrer" className="mt-2 block text-sm font-semibold text-slate-900 hover:text-blue-700">{decodeHtmlEntities(item.title)}</a>
                    <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-slate-600">{decodeHtmlEntities(item.ai_summary)}</p>
                  </article>
                );
              }) : <p className="rounded-xl border border-dashed border-slate-200 p-5 text-sm text-slate-500">No portfolio-matched news is available yet. Sync market data to refresh the feed.</p>}
            </div>
          </Card>

          <div className="space-y-3">
            <Card id="portfolioEmailAlerts" className="space-y-3">
              <CardHeader className="mb-0">
                <div className="flex items-center gap-2"><Bell className="h-4 w-4 text-blue-600" /><CardTitle className="text-base">EOD email alerts</CardTitle></div>
                <Badge className={alertsEnabled ? "border-emerald-200 bg-emerald-50 text-emerald-700" : ""}>{alertsEnabled ? "Active" : "Paused"}</Badge>
              </CardHeader>
              <p className="text-xs text-slate-500">Get portfolio P&amp;L, watchlist movers, held stocks in today&apos;s market top 20 and relevant news in a daily digest.</p>
              <form onSubmit={handleSaveAlerts} className="space-y-3">
                <label className="block text-xs font-medium text-slate-600">Email address<Input type="email" placeholder="you@domain.com" value={alertEmail} onChange={(event) => setAlertEmail(event.target.value)} className="mt-1" /></label>
                <label className="block text-xs font-medium text-slate-600">Send time (IST)<select value={alertTime} onChange={(event) => setAlertTime(event.target.value)} className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm"><option value="15:35">15:35 · Market close</option><option value="15:45">15:45 · EOD default</option><option value="18:00">18:00 · Evening</option></select></label>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-600"><input type="checkbox" checked={alertsEnabled} onChange={(event) => setAlertsEnabled(event.target.checked)} className="h-4 w-4 accent-blue-600" />Enable automatic daily alerts</label>
                <div className="flex flex-wrap gap-2"><Button type="submit" variant="secondary" size="sm" disabled={savingAlerts}>{savingAlerts ? "Saving…" : "Save settings"}</Button><Button type="button" size="sm" disabled={sendingMail} onClick={() => void handleSendMail()}><Send className="h-3.5 w-3.5" />{sendingMail ? "Sending…" : "Send now"}</Button></div>
              </form>
              {mailError && <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700">{mailError}</p>}
              {mailNotice && <p className="rounded-lg bg-blue-50 p-2 text-xs text-blue-800">{mailNotice}</p>}
              {mailPreview && <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-2 text-[10px]">{mailPreview}</pre>}
            </Card>
            <Card className="space-y-2">
              <CardHeader className="mb-0"><CardTitle className="text-sm">Portfolio alert coverage</CardTitle></CardHeader>
              <p className="text-xs text-slate-500">Alerts are matched against the current holdings returned by your portfolio API. Holdings updates recalculate ticker matches and combined weight.</p>
              <p className="font-mono text-xs font-semibold text-blue-700">{holdings.length} active positions · {newsAlerts.length} matching items</p>
            </Card>
          </div>
        </div>
      )}

      {showImportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-sm" onClick={() => setShowImportModal(false)}>
          <section role="dialog" aria-modal="true" aria-labelledby="broker-import-title" onClick={(event) => event.stopPropagation()} className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div><h2 id="broker-import-title" className="text-lg font-bold text-slate-900">Import holdings from Groww, Zerodha, Upstox &amp; Others</h2><p className="mt-1 text-sm text-slate-500">Choose a source, then refresh connected holdings or upload a statement.</p></div>
              <button type="button" onClick={() => setShowImportModal(false)} aria-label="Close import dialog" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {BROKERS.map((broker) => (
                <button key={broker.key} type="button" aria-pressed={selectedBroker === broker.key} onClick={() => setSelectedBroker(broker.key)}
                  className={cn("flex items-center gap-3 rounded-xl border p-3 text-left transition-colors", selectedBroker === broker.key ? "border-blue-500 bg-blue-50 ring-1 ring-blue-200" : "border-slate-200 hover:bg-slate-50")}>
                  <BrokerLogo broker={broker.key} size="large" />
                  <span><strong className="block text-sm">{broker.label}</strong><span className="text-xs text-slate-500">{broker.detail}</span></span>
                </button>
              ))}
            </div>
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-blue-200 bg-blue-50 p-3 text-xs leading-relaxed text-blue-900">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
              <p><strong>Read-only access.</strong> Holdings are used for portfolio analytics only. No trading permissions are requested. Existing connected holdings refresh through the account sync; new positions can be imported from a broker statement or CDSL CAS.</p>
            </div>
            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
              <Button type="button" className="flex-1" disabled={syncing} onClick={() => { setShowImportModal(false); void handleSyncPortfolio(); }}>
                <RefreshCw className={cn("h-4 w-4", syncing && "animate-spin")} />Connect &amp; Import Holdings
              </Button>
              <label className="flex h-10 cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                <input type="file" accept=".csv,.tsv,.txt,text/csv" className="sr-only" onChange={(event) => void handleFileSelect(event)} />
                <Upload className="h-4 w-4" />Upload CSV / CDSL CAS
              </label>
            </div>
            <details className="mt-3 rounded-xl border border-slate-200 p-3">
              <summary className="cursor-pointer text-xs font-semibold text-slate-700">Paste statement CSV</summary>
              <textarea value={csvText} onChange={(event) => setCsvText(event.target.value)} rows={5} placeholder="Ticker,Qty,BuyPrice&#10;RELIANCE,10,2500" className="mt-2 w-full rounded-lg border border-slate-200 p-2 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-blue-500" />
              <Button type="button" size="sm" className="mt-2" disabled={analyzingCsv} onClick={() => void handleCsvUpload(csvText)}>{analyzingCsv ? "Importing…" : "Import pasted CSV"}</Button>
            </details>
            <p className="mt-3 text-[11px] text-slate-500">Selected source: {BROKERS.find((broker) => broker.key === selectedBroker)?.label}. Direct broker OAuth availability depends on your configured account connector.</p>
          </section>
        </div>
      )}
    </div>
  );
}
