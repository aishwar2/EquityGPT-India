"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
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
  Plus,
  PieChart,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingUp,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { marketApi } from "@/lib/api";
import type { MutualFundDetail, MutualFundItem, MutualFundSearchItem } from "@/lib/types";
import { formatSipDate, getNextSipDate } from "@/lib/mutualFundPortfolio";
import { cn, formatINR, formatSignedPct } from "@/lib/utils";
import { useAppStore, type MutualFundInvestment } from "@/store/useAppStore";
import {
  calculateMutualFundHolding,
  calculateMutualFundPortfolio,
  getTodayIstDate,
} from "@/utils/mfMath";

type NavTimeframe = "3M" | "6M" | "1Y" | "3Y" | "5Y" | "ALL";

interface PurchaseNavPreview {
  scheme_code: number;
  invested_on: string;
  resolved_nav_date: string;
  purchase_nav: number;
  units: number;
  amount: number;
}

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

function syncTrackedNav(detail: MutualFundDetail) {
  const tracked = useAppStore.getState().trackedMutualFunds;
  const existing = tracked.find((fund) => fund.scheme_code === detail.scheme_code);
  if (!existing) return;
  const today = getTodayIstDate();
  const investments = (existing.investments ?? []).map((investment) => {
    const navPoint = detail.nav_history.find((point) => point.date >= investment.date);
    if (!navPoint) return investment;
    return {
      date: navPoint.date,
      amount: investment.amount,
      nav: navPoint.nav,
      units: Math.round((investment.amount / navPoint.nav) * 10000) / 10000,
    };
  });
  const activeInvestments = investments.filter((investment) => investment.date <= today);
  const transactionInvested = activeInvestments.reduce((sum, investment) => sum + investment.amount, 0);
  const transactionUnits = activeInvestments.reduce((sum, investment) => sum + investment.units, 0);
  const oldRecordedUnits = (existing.investments ?? []).reduce((sum, investment) => sum + investment.units, 0);
  const legacyUnits = Math.max(existing.units - oldRecordedUnits, 0);
  const legacyInvested =
    existing.unattributed_invested_amount ??
    Math.max(existing.invested_amount - (existing.investments ?? []).reduce((sum, item) => sum + item.amount, 0), 0);
  const latestNavDate = detail.latest_nav_date ?? detail.latest_date;
  const updatedFund = {
    ...existing,
    units: transactionUnits + legacyUnits,
    invested_amount: transactionInvested + legacyInvested,
    average_nav: transactionUnits + legacyUnits > 0
      ? (transactionInvested + legacyInvested) / (transactionUnits + legacyUnits)
      : 0,
    latest_nav: detail.latest_nav,
    latest_nav_date: latestNavDate,
    investments,
  };
  if (JSON.stringify(existing) !== JSON.stringify(updatedFund)) {
    useAppStore.getState().setTrackedMutualFunds(
      tracked.map((fund) => fund.scheme_code === detail.scheme_code ? updatedFund : fund)
    );
  }
}

function localDateValue(date: Date): string {
  return getTodayIstDate(date);
}

function formatInvestmentDate(value: string): string {
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? "Unknown date"
    : date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

function formatNavAsOf(value: string | null): string {
  if (!value) return "NAV timestamp unavailable";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "NAV timestamp unavailable";
  return `As of ${new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date)} IST`;
}

export default function MutualFundsPage() {
  const trackedMutualFunds = useAppStore((s) => s.trackedMutualFunds);
  const setTrackedMutualFunds = useAppStore((s) => s.setTrackedMutualFunds);
  const user = useAppStore((s) => s.user);
  const hasHydrated = useAppStore((s) => s.hasHydrated);
  const fundSyncReady = useRef(false);
  const riskProfile = useAppStore((s) => s.user?.risk_profile ?? "moderate");
  const [funds, setFunds] = useState<MutualFundItem[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [sourceLabel, setSourceLabel] = useState<string>("AMFI / MFAPI Live");
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [filterText, setFilterText] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [navAsOf, setNavAsOf] = useState<string | null>(null);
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
  const [investmentAmount, setInvestmentAmount] = useState("");
  const [investmentDate, setInvestmentDate] = useState(() => localDateValue(new Date()));
  const [purchasePreview, setPurchasePreview] = useState<PurchaseNavPreview | null>(null);
  const [resolvingPurchaseNav, setResolvingPurchaseNav] = useState(false);
  const [purchasePreviewError, setPurchasePreviewError] = useState<string | null>(null);
  const [sipMonthlyAmount, setSipMonthlyAmount] = useState("");
  const [sipDay, setSipDay] = useState("");
  const [trackerMessage, setTrackerMessage] = useState<string | null>(null);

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
        setNavAsOf(res.as_of_ist);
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
    if (!user?.id || !hasHydrated) return;
    const userId = user.id;
    let active = true;
    fundSyncReady.current = false;
    async function syncFromAccount() {
      try {
        const { funds: remoteFunds } = await marketApi.getTrackedMutualFunds();
        if (!active) return;
        const state = useAppStore.getState();
        const localFunds =
          state.trackedMutualFundsOwnerId === userId ? state.trackedMutualFunds : [];
        if (remoteFunds.length > 0) {
          setTrackedMutualFunds(remoteFunds);
        } else if (localFunds.length > 0) {
          await marketApi.syncTrackedMutualFunds(localFunds);
        } else {
          setTrackedMutualFunds([]);
        }
        fundSyncReady.current = true;
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? `Unable to sync tracked funds to your account: ${err.message}`
              : "Unable to sync tracked funds to your account."
          );
        }
      }
    }
    void syncFromAccount();
    return () => {
      active = false;
      fundSyncReady.current = false;
    };
  }, [hasHydrated, setTrackedMutualFunds, user?.id]);

  useEffect(() => {
    if (!user?.id || !hasHydrated || !fundSyncReady.current) return;
    void marketApi.syncTrackedMutualFunds(trackedMutualFunds).catch((err) => {
      setError(
        err instanceof Error
          ? `Unable to save tracked funds to your account: ${err.message}`
          : "Unable to save tracked funds to your account."
      );
    });
  }, [hasHydrated, trackedMutualFunds, user?.id]);

  useEffect(() => {
    if (!selectedCode) return;
    let active = true;
    setLoadingDetail(true);
    marketApi
      .getMutualFundDetail(selectedCode)
      .then((res) => {
        if (!active) return;
        setDetail(res);
        syncTrackedNav(res);
        if (res.nav_fetched_at_ist) setNavAsOf(res.nav_fetched_at_ist);
        const trackedFund = useAppStore
          .getState()
          .trackedMutualFunds.find((fund) => fund.scheme_code === res.scheme_code);
        setSipMonthlyAmount(trackedFund?.sip_monthly_amount?.toString() ?? "");
        setSipDay(trackedFund?.sip_day?.toString() ?? "");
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
    if (!hasHydrated || trackedMutualFunds.length === 0) return;
    let active = true;
    const schemeCodes = [...new Set(
      trackedMutualFunds
        .map((fund) => fund.scheme_code)
        .filter((schemeCode) => schemeCode !== selectedCode)
    )];
    const pendingCodes = [...schemeCodes];
    async function fetchNextTrackedNav(): Promise<void> {
      while (active && pendingCodes.length > 0) {
        const schemeCode = pendingCodes.shift();
        if (schemeCode === undefined) return;
        try {
          const navDetail = await marketApi.getMutualFundDetail(schemeCode);
          if (!active) return;
          syncTrackedNav(navDetail);
          if (navDetail.nav_fetched_at_ist) setNavAsOf((current) =>
            !current || navDetail.nav_fetched_at_ist! > current ? navDetail.nav_fetched_at_ist! : current
          );
        } catch (err) {
          if (active) {
            setError(err instanceof Error
              ? `Unable to refresh NAV for scheme ${schemeCode}: ${err.message}`
              : `Unable to refresh NAV for scheme ${schemeCode}.`);
          }
        }
      }
    }
    void Promise.all(
      Array.from({ length: Math.min(6, schemeCodes.length) }, () => fetchNextTrackedNav())
    );
    return () => {
      active = false;
    };
  }, [hasHydrated, trackedMutualFunds, selectedCode]);

  useEffect(() => {
    const amount = Number(investmentAmount);
    if (!detail || !investmentAmount.trim() || !Number.isFinite(amount) || amount <= 0 || !investmentDate) {
      setPurchasePreview(null);
      setPurchasePreviewError(null);
      setResolvingPurchaseNav(false);
      return;
    }

    let active = true;
    const timer = setTimeout(() => {
      setPurchasePreview(null);
      setPurchasePreviewError(null);
      setResolvingPurchaseNav(true);
      marketApi.resolveMutualFundPurchaseNav(detail.scheme_code, investmentDate, amount)
        .then((preview) => {
          if (active) {
            setPurchasePreview({ ...preview, amount });
          }
        })
        .catch((err) => {
          if (active) {
            setPurchasePreviewError(err instanceof Error ? err.message : "Could not resolve purchase NAV.");
          }
        })
        .finally(() => {
          if (active) setResolvingPurchaseNav(false);
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [detail, investmentAmount, investmentDate]);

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
      const schemeCodes = [...new Set([
        selectedCode,
        ...trackedMutualFunds.map((fund) => fund.scheme_code),
      ])];
      const res = await marketApi.refreshMutualFundNavs(schemeCodes);
      setFunds(res.curated_funds);
      setCategories(res.categories || []);
      setSourceLabel(res.curated_funds[0]?.source || "AMFI / MFAPI Live");
      setNavAsOf(res.as_of_ist);
      const updatedDetail = res.items.find((item) => item.scheme_code === selectedCode);
      if (!updatedDetail) {
        throw new Error(`Refresh response did not include selected scheme ${selectedCode}.`);
      }
      setDetail(updatedDetail);
      for (const navDetail of res.items) syncTrackedNav(navDetail);
    } catch (err) {
      setError(err instanceof Error ? `Unable to refresh live NAVs: ${err.message}` : "Unable to refresh live NAVs.");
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

  const smartShortlist = useMemo(() => {
    const fitsRiskProfile = (risk: string) => {
      const normalized = risk.trim().toLowerCase();
      if (riskProfile === "conservative") return normalized === "low" || normalized === "moderate";
      if (riskProfile === "moderate") {
        return ["low", "moderate", "moderately high"].includes(normalized);
      }
      return true;
    };
    return funds
      .filter((fund) => fitsRiskProfile(fund.risk_level))
      .sort((a, b) => {
        const aReturn = a.return_3y ?? a.return_5y ?? a.return_1y ?? -Infinity;
        const bReturn = b.return_3y ?? b.return_5y ?? b.return_1y ?? -Infinity;
        return bReturn - aReturn;
      })
      .slice(0, 3);
  }, [funds, riskProfile]);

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

  const todayDate = localDateValue(new Date());
  const trackedValuations = trackedMutualFunds.map((fund) => ({
    fund,
    valuation: calculateMutualFundHolding(
      fund.investments ?? [],
      fund.latest_nav,
      fund.latest_nav_date ?? "",
      todayDate
    ),
  }));
  const portfolioValuation = calculateMutualFundPortfolio(
    trackedMutualFunds.map((fund) => ({
      transactions: fund.investments ?? [],
      latest_nav: fund.latest_nav,
      latest_nav_date: fund.latest_nav_date ?? "",
      today: todayDate,
    }))
  );
  const trackedInvested = portfolioValuation.invested;
  const trackedValue = portfolioValuation.current_value;
  const trackedPnl = portfolioValuation.unrealized_pnl;
  const activeTrackedValuations = trackedValuations.filter(({ valuation }) => valuation.status === "ACTIVE");
  const largestTrackedFund = [...activeTrackedValuations].sort(
    (a, b) => b.valuation.current_value - a.valuation.current_value
  )[0]?.fund;
  const largestFundWeight =
    trackedValue > 0 && largestTrackedFund
      ? (calculateMutualFundHolding(
          largestTrackedFund.investments ?? [],
          largestTrackedFund.latest_nav,
          largestTrackedFund.latest_nav_date ?? "",
          todayDate
        ).current_value / trackedValue) * 100
      : 0;
  const trackedCategories = new Set(activeTrackedValuations.map(({ fund }) => fund.category)).size;

  async function addSelectedFund() {
    if (!detail) return;
    const amount = Number(investmentAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setTrackerMessage("Enter an investment amount greater than zero.");
      return;
    }
    if (
      !Number.isFinite(new Date(`${investmentDate}T00:00:00`).getTime()) ||
      investmentDate > todayDate
    ) {
      setTrackerMessage("Choose a valid investment date that is not in the future.");
      return;
    }
    setTrackerMessage(null);
    setPurchasePreviewError(null);
    setResolvingPurchaseNav(true);
    let resolvedPurchase: PurchaseNavPreview;
    try {
      const preview =
        purchasePreview?.scheme_code === detail.scheme_code &&
        purchasePreview.invested_on === investmentDate &&
        purchasePreview.amount === amount
          ? purchasePreview
          : await marketApi.resolveMutualFundPurchaseNav(detail.scheme_code, investmentDate, amount);
      resolvedPurchase = { ...preview, amount };
      setPurchasePreview(resolvedPurchase);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not resolve purchase NAV.";
      setPurchasePreviewError(message);
      setTrackerMessage(`Unable to add investment: ${message}`);
      setResolvingPurchaseNav(false);
      return;
    }
    setResolvingPurchaseNav(false);

    const units = resolvedPurchase.units;
    const existing = trackedMutualFunds.find((fund) => fund.scheme_code === detail.scheme_code);
    const investedAmount = (existing?.invested_amount ?? 0) + amount;
    const totalUnits = (existing?.units ?? 0) + units;
    const recordedAmount =
      existing?.investments?.reduce((sum, investment) => sum + investment.amount, 0) ?? 0;
    const unattributedAmount =
      existing?.unattributed_invested_amount ??
      Math.max((existing?.invested_amount ?? 0) - recordedAmount, 0);
    const newInvestment: MutualFundInvestment = {
      date: resolvedPurchase.resolved_nav_date,
      amount,
      units,
      nav: resolvedPurchase.purchase_nav,
    };
    const updatedFund = {
      scheme_code: detail.scheme_code,
      scheme_name: detail.scheme_name,
      category: detail.category,
      units: totalUnits,
      invested_amount: investedAmount,
      average_nav: investedAmount / totalUnits,
      latest_nav: detail.latest_nav,
      latest_nav_date: detail.latest_nav_date ?? detail.latest_date,
      investments: [...(existing?.investments ?? []), newInvestment],
      unattributed_invested_amount: unattributedAmount,
      sip_monthly_amount: existing?.sip_monthly_amount,
      sip_day: existing?.sip_day,
    };
    setTrackedMutualFunds([
      ...trackedMutualFunds.filter((fund) => fund.scheme_code !== detail.scheme_code),
      updatedFund,
    ]);
    setInvestmentAmount("");
    setInvestmentDate(todayDate);
    setPurchasePreview(null);
    setTrackerMessage(
      `${detail.short_name} added at NAV ${formatINR(resolvedPurchase.purchase_nav, 4)} on ${formatInvestmentDate(resolvedPurchase.resolved_nav_date)}.`
    );
  }

  function saveSipSchedule() {
    if (!detail) return;
    const monthlyAmountText = sipMonthlyAmount.trim();
    const sipDayText = sipDay.trim();
    const existing = trackedMutualFunds.find((fund) => fund.scheme_code === detail.scheme_code);

    if (!monthlyAmountText && !sipDayText) {
      if (!existing?.sip_day) {
        setTrackerMessage("Enter a monthly SIP amount and day of month.");
        return;
      }
      setTrackedMutualFunds(
        trackedMutualFunds.map((fund) =>
          fund.scheme_code === detail.scheme_code
            ? { ...fund, sip_monthly_amount: undefined, sip_day: undefined }
            : fund
        )
      );
      setTrackerMessage("SIP schedule removed.");
      return;
    }

    const monthlyAmount = Number(monthlyAmountText);
    const day = Number(sipDayText);
    if (!Number.isFinite(monthlyAmount) || monthlyAmount <= 0 || !Number.isInteger(day) || day < 1 || day > 31) {
      setTrackerMessage("Enter a monthly amount and a SIP day from 1 to 31.");
      return;
    }

    const scheduledFund = existing
      ? {
          ...existing,
          sip_monthly_amount: monthlyAmount,
          sip_day: day,
        }
      : {
          scheme_code: detail.scheme_code,
          scheme_name: detail.scheme_name,
          category: detail.category,
          units: 0,
          invested_amount: 0,
          average_nav: detail.latest_nav,
          latest_nav: detail.latest_nav,
          investments: [],
          unattributed_invested_amount: 0,
          sip_monthly_amount: monthlyAmount,
          sip_day: day,
        };
    setTrackedMutualFunds([
      ...trackedMutualFunds.filter((fund) => fund.scheme_code !== detail.scheme_code),
      scheduledFund,
    ]);
    setTrackerMessage(`SIP schedule saved. Next SIP: ${formatSipDate(getNextSipDate(day) ?? "")}.`);
  }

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
          <span className="text-[11px] font-mono text-muted-foreground">{formatNavAsOf(navAsOf)}</span>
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

      <Card className="space-y-3">
        <CardHeader className="mb-0">
          <div>
            <CardTitle className="text-base">My tracked mutual funds</CardTitle>
            <p className="text-[11px] text-muted-foreground">AMFI live NAV valuation · active transactions only · {formatNavAsOf(navAsOf)}</p>
          </div>
        </CardHeader>
        {trackedMutualFunds.length > 0 && (
          <>
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl border border-border/70 bg-background/60 p-2.5 sm:p-3">
                <p className="text-[10px] text-muted-foreground sm:text-[11px]">Current value</p>
                <p className="mt-1 truncate font-mono text-xs font-bold sm:text-sm">{formatINR(trackedValue, 0)}</p>
              </div>
              <div className="rounded-xl border border-border/70 bg-background/60 p-2.5 sm:p-3">
                <p className="text-[10px] text-muted-foreground sm:text-[11px]">Invested</p>
                <p className="mt-1 truncate font-mono text-xs font-bold sm:text-sm">{formatINR(trackedInvested, 0)}</p>
              </div>
              <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-2.5 sm:p-3">
                <p className="text-[10px] text-muted-foreground sm:text-[11px]">Earnings / loss</p>
                <p className={cn("mt-1 truncate font-mono text-xs font-bold sm:text-sm", trackedPnl >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")}>
                  {trackedPnl >= 0 ? "+" : "-"}{formatINR(Math.abs(trackedPnl), 0)}
                  <span className="ml-1 text-[10px] font-medium sm:text-[11px]">
                    ({portfolioValuation.return_pct === null ? "—" : formatSignedPct(portfolioValuation.return_pct)})
                  </span>
                </p>
                <p className="mt-1 text-[10px] text-muted-foreground">
                  Portfolio XIRR {portfolioValuation.xirr === null ? "—" : formatSignedPct(portfolioValuation.xirr * 100)}
                </p>
              </div>
            </div>
            <div className="rounded-lg border border-indigo-500/20 bg-indigo-500/5 px-3 py-2 text-[11px] text-muted-foreground">
              <span className="font-semibold text-foreground">Portfolio check: </span>
              {largestFundWeight >= 60
                ? `${largestTrackedFund?.scheme_name} represents ${largestFundWeight.toFixed(0)}% of tracked value.`
                : `Tracked across ${trackedCategories} ${trackedCategories === 1 ? "category" : "categories"}; largest fund is ${largestFundWeight.toFixed(0)}% of value.`}
            </div>
          </>
        )}
        {trackedMutualFunds.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-3 py-4 text-xs text-muted-foreground">
            Select a fund below and add your investment amount to start tracking it here and on your dashboard.
          </p>
        ) : (
          <div className="divide-y divide-border/60">
            {trackedValuations.map(({ fund, valuation }) => {
              const investments = [...(fund.investments ?? [])].sort((a, b) =>
                a.date.localeCompare(b.date)
              );
              const isUpcoming = valuation.status === "UPCOMING_SIP" && fund.units <= 0;
              const needsHistory = valuation.status === "UPCOMING_SIP" && fund.units > 0;
              const isBreakeven =
                valuation.unrealized_pnl !== null &&
                valuation.first_invested_date === fund.latest_nav_date &&
                Math.abs(valuation.unrealized_pnl) < 1;
              const latestNavDate = fund.latest_nav_date
                ? formatInvestmentDate(fund.latest_nav_date)
                : "NAV date unavailable";
              const nextSipDate = fund.sip_day ? getNextSipDate(fund.sip_day) : null;
              return (
                <div key={fund.scheme_code} className="py-3">
                  <div className="grid gap-3 md:grid-cols-[minmax(0,1.7fr)_minmax(115px,0.8fr)_minmax(130px,1fr)_minmax(155px,1fr)_auto] md:items-center">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold">{fund.scheme_name}</p>
                      <p className="text-[10px] text-muted-foreground">{fund.category}</p>
                      <p className="mt-1 font-mono text-[10px] tabular-nums text-muted-foreground">
                        {valuation.status === "ACTIVE"
                          ? `${valuation.total_units.toFixed(4)} units · Avg NAV ${formatINR(valuation.weighted_avg_nav ?? 0, 4)}`
                          : needsHistory
                            ? `${fund.units.toFixed(4)} legacy units · transaction history needed`
                            : "0 units · no completed investments"}
                      </p>
                    </div>
                    <div>
                      <p className="text-[9px] uppercase tracking-wide text-muted-foreground">Live NAV</p>
                      <p className="font-mono text-xs font-semibold tabular-nums">{formatINR(fund.latest_nav, 4)}</p>
                      <p className="text-[10px] text-muted-foreground">{latestNavDate}</p>
                    </div>
                    <div>
                      <p className="text-[9px] uppercase tracking-wide text-muted-foreground">Invested</p>
                      <p className="font-mono text-xs font-semibold tabular-nums">{formatINR(valuation.total_invested, 0)}</p>
                      <p className="mt-1 text-[9px] uppercase tracking-wide text-muted-foreground">Current value</p>
                      <p className="font-mono text-xs font-semibold tabular-nums">{formatINR(valuation.current_value, 0)}</p>
                    </div>
                    <div className="md:text-right">
                      {isUpcoming ? (
                        <Badge tone="bg-amber-500/10 text-amber-700 border-amber-500/20" className="text-[9px]">
                          Pending First SIP / NAV Sync
                        </Badge>
                      ) : needsHistory ? (
                        <Badge tone="bg-amber-500/10 text-amber-700 border-amber-500/20" className="text-[9px]">
                          Transaction history needed
                        </Badge>
                      ) : (
                        <>
                          <p className={cn(
                            "font-mono text-xs font-semibold tabular-nums",
                            (valuation.unrealized_pnl ?? 0) >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                          )}>
                            {isBreakeven
                              ? "Breakeven"
                              : `${(valuation.unrealized_pnl ?? 0) >= 0 ? "+" : "-"}${formatINR(Math.abs(valuation.unrealized_pnl ?? 0), 0)} · ${formatSignedPct(valuation.absolute_return_pct ?? 0)}`}
                          </p>
                          <p className="mt-1 text-[10px] text-muted-foreground">
                            {valuation.holding_days !== null && valuation.holding_days < 30
                              ? `${valuation.xirr_label}: ${formatSignedPct(valuation.absolute_return_pct ?? 0)}`
                              : valuation.xirr === null
                                ? "Annualized XIRR unavailable"
                                : `Annualized XIRR ${formatSignedPct(valuation.xirr * 100)}`}
                          </p>
                        </>
                      )}
                    </div>
                    <button
                      type="button"
                      title={`Remove ${fund.scheme_name}`}
                      aria-label={`Remove ${fund.scheme_name}`}
                      onClick={() => setTrackedMutualFunds(trackedMutualFunds.filter((item) => item.scheme_code !== fund.scheme_code))}
                      className="justify-self-end rounded-lg p-2 text-muted-foreground hover:bg-rose-500/10 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  {fund.sip_day && fund.sip_monthly_amount && nextSipDate && (
                    <p className="mt-1 text-[10px] font-medium text-indigo-700 dark:text-indigo-300">
                      Next SIP {formatSipDate(nextSipDate)} · {formatINR(fund.sip_monthly_amount, 0)}/mo
                    </p>
                  )}
                  {investments.length > 0 && (
                    <details className="mt-1 pl-1">
                      <summary className="w-fit cursor-pointer text-[10px] font-medium text-indigo-700 dark:text-indigo-300">
                        Purchase history ({investments.length})
                      </summary>
                      <div className="mt-1 space-y-1">
                        {investments.map((investment, index) => (
                          <p key={`${investment.date}:${index}`} className="flex justify-between gap-3 text-[10px] text-muted-foreground">
                            <span>{formatInvestmentDate(investment.date)} · NAV {formatINR(investment.nav, 4)}</span>
                            <span className="shrink-0">{formatINR(investment.amount, 0)} · {investment.units.toFixed(4)} units</span>
                          </p>
                        ))}
                        {(fund.unattributed_invested_amount ?? 0) > 0.01 && (
                          <p className="text-[10px] text-amber-700 dark:text-amber-300">
                            {formatINR(fund.unattributed_invested_amount ?? 0, 0)} of earlier investment has no recorded date; XIRR is omitted.
                          </p>
                        )}
                      </div>
                    </details>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Card className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="shrink-0">
          <p className="text-xs font-bold">Smart shortlist</p>
          <p className="text-[10px] text-muted-foreground">
            {riskProfile} risk · ranked by trailing returns
          </p>
        </div>
        <div className="grid flex-1 grid-cols-1 gap-2 sm:grid-cols-3">
          {smartShortlist.map((fund) => (
            <button
              type="button"
              key={fund.scheme_code}
              onClick={() => setSelectedCode(fund.scheme_code)}
              className="min-w-0 rounded-xl border border-border bg-background/60 px-3 py-2 text-left transition-colors hover:border-indigo-500/45"
            >
              <span className="block truncate text-[11px] font-semibold">{fund.short_name}</span>
              <span className="mt-0.5 flex items-center justify-between gap-2 text-[10px]">
                <span className="truncate text-muted-foreground">{fund.risk_level} risk</span>
                <span className={cn("shrink-0 font-mono font-bold", (fund.return_3y ?? fund.return_5y ?? 0) >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")}>
                  {fmtReturn(fund.return_3y ?? fund.return_5y ?? fund.return_1y)}
                </span>
              </span>
            </button>
          ))}
          {smartShortlist.length === 0 && (
            <p className="col-span-full rounded-lg bg-background/60 px-3 py-2 text-[11px] text-muted-foreground">
              Fund shortlist will appear when the curated NAV list is available.
            </p>
          )}
        </div>
        <p className="text-[10px] text-muted-foreground sm:max-w-36">
          Historical returns are not a forecast or investment recommendation.
        </p>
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

                <div className="rounded-xl border border-indigo-500/25 bg-indigo-500/5 p-3">
                  <p className="text-[11px] font-semibold text-foreground">
                    Add investment to tracker
                  </p>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="mf-investment-amount" className="text-[10px] text-muted-foreground">Amount (₹)</label>
                      <Input
                        id="mf-investment-amount"
                        type="number"
                        min="1"
                        step="500"
                        value={investmentAmount}
                        onChange={(event) => setInvestmentAmount(event.target.value)}
                        placeholder="e.g. 5,000"
                        className="mt-1 h-9"
                      />
                    </div>
                    <div>
                      <label htmlFor="mf-investment-date" className="text-[10px] text-muted-foreground">Invested on</label>
                      <Input
                        id="mf-investment-date"
                        type="date"
                        max={todayDate}
                        value={investmentDate}
                        onChange={(event) => setInvestmentDate(event.target.value)}
                        className="mt-1 h-9"
                      />
                    </div>
                    <div className="col-span-2 min-h-8 text-[10px]">
                      {resolvingPurchaseNav && (
                        <p className="text-muted-foreground">Resolving historical NAV…</p>
                      )}
                      {purchasePreview &&
                        purchasePreview.scheme_code === detail.scheme_code &&
                        purchasePreview.invested_on === investmentDate &&
                        purchasePreview.amount === Number(investmentAmount) && (
                          <p className="font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
                            NAV {formatINR(purchasePreview.purchase_nav, 4)} on {formatInvestmentDate(purchasePreview.resolved_nav_date)}
                            {" · "}{purchasePreview.units.toFixed(4)} units
                          </p>
                        )}
                      {purchasePreviewError && (
                        <p role="alert" className="text-rose-700 dark:text-rose-300">{purchasePreviewError}</p>
                      )}
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      onClick={addSelectedFund}
                      disabled={resolvingPurchaseNav || !purchasePreview ||
                        purchasePreview.scheme_code !== detail.scheme_code ||
                        purchasePreview.invested_on !== investmentDate ||
                        purchasePreview.amount !== Number(investmentAmount)}
                      className="col-span-2"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add fund
                    </Button>
                  </div>
                </div>

                <div className="rounded-xl border border-border bg-background/50 p-3">
                  <p className="text-[11px] font-semibold text-foreground">Monthly SIP schedule</p>
                  <p className="mt-0.5 text-[10px] text-muted-foreground">
                    Optional reminder only; this does not place or debit an order.
                  </p>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="mf-sip-amount" className="text-[10px] text-muted-foreground">Monthly amount (₹)</label>
                      <Input
                        id="mf-sip-amount"
                        type="number"
                        min="1"
                        step="500"
                        value={sipMonthlyAmount}
                        onChange={(event) => setSipMonthlyAmount(event.target.value)}
                        placeholder="e.g. 5,000"
                        className="mt-1 h-9"
                      />
                    </div>
                    <div>
                      <label htmlFor="mf-sip-day" className="text-[10px] text-muted-foreground">SIP day (1–31)</label>
                      <Input
                        id="mf-sip-day"
                        type="number"
                        min="1"
                        max="31"
                        step="1"
                        value={sipDay}
                        onChange={(event) => setSipDay(event.target.value)}
                        placeholder="e.g. 10"
                        className="mt-1 h-9"
                      />
                    </div>
                    <Button type="button" size="sm" variant="secondary" onClick={saveSipSchedule} className="col-span-2">
                      Save SIP schedule
                    </Button>
                  </div>
                  {sipDay && Number.isInteger(Number(sipDay)) && Number(sipDay) >= 1 && Number(sipDay) <= 31 && (
                    <p className="mt-2 text-[10px] text-muted-foreground">
                      Next SIP date: <span className="font-semibold text-foreground">{formatSipDate(getNextSipDate(Number(sipDay)) ?? "")}</span>
                    </p>
                  )}
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    Leave both fields blank and save to remove the schedule.
                  </p>
                  {trackerMessage && <p role="status" className="mt-2 text-[11px] text-indigo-700 dark:text-indigo-300">{trackerMessage}</p>}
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
