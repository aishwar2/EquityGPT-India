import type { PortfolioHistorySnapshot } from "@/store/useAppStore";
import type { PortfolioHolding, StockPricePoint } from "@/lib/types";

const TRADING_DAYS_PER_YEAR = 252;
const RISK_FREE_RATE = 0.06;
const MAX_SNAPSHOT_GAP_DAYS = 4;
const MIN_SHARPE_OBSERVATIONS = 20;
const MIN_ANNUAL_RETURN_OBSERVATIONS = 120;
const MIN_ANNUAL_RETURN_HISTORY_DAYS = 180;

export interface PortfolioRiskMetrics {
  observationCount: number;
  sharpeRatio: number | null;
  maxDrawdownPct: number | null;
  historicalAnnualReturnRange: [number, number] | null;
}

export type HoldingPerformanceRange = "1M" | "3M" | "6M" | "1Y" | "ALL";

export interface HoldingPerformance {
  ticker: string;
  name: string;
  sector: string;
  startDate: string;
  startPrice: number;
  currentPrice: number;
  priceChange: number;
  returnPct: number;
}

function daysBetween(start: string, end: string): number {
  const startTime = Date.parse(`${start}T00:00:00Z`);
  const endTime = Date.parse(`${end}T00:00:00Z`);
  return Math.round((endTime - startTime) / 86_400_000);
}

function tradingDaysBetween(start: string, end: string): number {
  let count = 0;
  const cursor = new Date(`${start}T00:00:00Z`);
  const endDate = new Date(`${end}T00:00:00Z`);
  while (cursor < endDate) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    const weekday = cursor.getUTCDay();
    if (weekday !== 0 && weekday !== 6) count += 1;
  }
  return count;
}

export function getIstDate(date: Date = new Date()): string {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function calculatePortfolioRiskMetrics(
  snapshots: PortfolioHistorySnapshot[],
  userId: number
): PortfolioRiskMetrics {
  const history = snapshots
    .filter(
      (snapshot) =>
        snapshot.userId === userId &&
        Number.isFinite(snapshot.currentValue) &&
        snapshot.currentValue > 0 &&
        Number.isFinite(snapshot.investedAmount) &&
        /^\d{4}-\d{2}-\d{2}$/.test(snapshot.date)
    )
    .sort((a, b) => a.date.localeCompare(b.date));
  const dailyReturns: number[] = [];
  let wealthIndex = 1;
  let peakIndex = 1;
  let maxDrawdown = 0;
  let validIntervals = 0;

  for (let index = 1; index < history.length; index += 1) {
    const previous = history[index - 1];
    const current = history[index];
    const calendarDays = daysBetween(previous.date, current.date);
    const tradingDays = tradingDaysBetween(previous.date, current.date);

    if (
      calendarDays <= 0 ||
      calendarDays > MAX_SNAPSHOT_GAP_DAYS ||
      tradingDays <= 0
    ) {
      wealthIndex = 1;
      peakIndex = 1;
      continue;
    }

    const netContribution = current.investedAmount - previous.investedAmount;
    const intervalReturn =
      (current.currentValue - previous.currentValue - netContribution) /
      previous.currentValue;
    if (!Number.isFinite(intervalReturn) || intervalReturn <= -1) continue;

    const dailyReturn = Math.pow(1 + intervalReturn, 1 / tradingDays) - 1;
    if (!Number.isFinite(dailyReturn)) continue;
    dailyReturns.push(dailyReturn);
    validIntervals += 1;

    wealthIndex *= 1 + intervalReturn;
    peakIndex = Math.max(peakIndex, wealthIndex);
    if (peakIndex > 0) {
      maxDrawdown = Math.max(maxDrawdown, (peakIndex - wealthIndex) / peakIndex);
    }
  }

  let sharpeRatio: number | null = null;
  if (dailyReturns.length >= MIN_SHARPE_OBSERVATIONS) {
    const dailyRiskFreeRate = Math.pow(1 + RISK_FREE_RATE, 1 / TRADING_DAYS_PER_YEAR) - 1;
    const excessReturns = dailyReturns.map((value) => value - dailyRiskFreeRate);
    const mean = excessReturns.reduce((sum, value) => sum + value, 0) / excessReturns.length;
    const variance =
      excessReturns.reduce((sum, value) => sum + (value - mean) ** 2, 0) /
      (excessReturns.length - 1);
    const standardDeviation = Math.sqrt(variance);
    if (standardDeviation > 0) {
      sharpeRatio = (mean / standardDeviation) * Math.sqrt(TRADING_DAYS_PER_YEAR);
    }
  }

  let historicalAnnualReturnRange: [number, number] | null = null;
  const firstSnapshot = history[0];
  const lastSnapshot = history[history.length - 1];
  const historyDays =
    firstSnapshot && lastSnapshot ? daysBetween(firstSnapshot.date, lastSnapshot.date) : 0;

  if (
    dailyReturns.length >= MIN_ANNUAL_RETURN_OBSERVATIONS &&
    historyDays >= MIN_ANNUAL_RETURN_HISTORY_DAYS
  ) {
    const dailyMean =
      dailyReturns.reduce((sum, value) => sum + value, 0) / dailyReturns.length;
    const dailyVariance =
      dailyReturns.reduce((sum, value) => sum + (value - dailyMean) ** 2, 0) /
      (dailyReturns.length - 1);
    const annualizedMean = dailyMean * TRADING_DAYS_PER_YEAR * 100;
    const annualizedVolatility =
      Math.sqrt(dailyVariance * TRADING_DAYS_PER_YEAR) * 100;
    historicalAnnualReturnRange = [
      Math.max(-100, annualizedMean - annualizedVolatility),
      annualizedMean + annualizedVolatility,
    ];
  }

  return {
    observationCount: validIntervals,
    sharpeRatio,
    maxDrawdownPct: validIntervals > 0 ? maxDrawdown * 100 : null,
    historicalAnnualReturnRange,
  };
}

export function calculateHoldingPerformance(
  snapshots: PortfolioHistorySnapshot[],
  userId: number,
  holdings: PortfolioHolding[],
  range: HoldingPerformanceRange,
  now: Date = new Date()
): HoldingPerformance[] {
  const history = snapshots
    .filter((snapshot) => snapshot.userId === userId && snapshot.holdings?.length)
    .sort((a, b) => a.date.localeCompare(b.date));
  const targetDate = getIstDate(now);
  const target = new Date(`${targetDate}T00:00:00Z`);
  const days = range === "1M" ? 30 : range === "3M" ? 90 : range === "6M" ? 180 : 365;
  if (range !== "ALL") target.setUTCDate(target.getUTCDate() - days);
  const targetKey = target.toISOString().slice(0, 10);

  const results: HoldingPerformance[] = [];
  for (const holding of holdings) {
    if (!Number.isFinite(holding.cmp) || holding.cmp <= 0) continue;
    const observations = history.flatMap((snapshot) => {
      const position = snapshot.holdings?.find((item) => item.ticker === holding.ticker);
      return position && Number.isFinite(position.cmp) && position.cmp > 0
        ? [{ date: snapshot.date, position }]
        : [];
    });
    if (!observations.length) continue;

    let anchor = observations[0];
    if (range !== "ALL") {
      const candidates = observations
        .filter((item) => item.date <= targetKey)
        .sort((a, b) => b.date.localeCompare(a.date));
      if (!candidates.length) continue;
      anchor = candidates[0];
    }
    if (anchor.date >= targetDate) continue;

    const returnPct = ((holding.cmp - anchor.position.cmp) / anchor.position.cmp) * 100;
    results.push({
      ticker: holding.ticker,
      name: holding.name,
      sector: holding.sector,
      startDate: anchor.date,
      startPrice: anchor.position.cmp,
      currentPrice: holding.cmp,
      priceChange: holding.cmp - anchor.position.cmp,
      returnPct,
    });
  }
  return results.sort((a, b) => b.returnPct - a.returnPct);
}

export function calculateHoldingPricePerformance(
  holdings: PortfolioHolding[],
  historyByTicker: Record<string, StockPricePoint[]>,
  range: HoldingPerformanceRange,
  now: Date = new Date()
): HoldingPerformance[] {
  const targetDate = getIstDate(now);
  const target = new Date(`${targetDate}T00:00:00Z`);
  const days = range === "1M" ? 30 : range === "3M" ? 90 : range === "6M" ? 180 : 365;
  if (range !== "ALL") target.setUTCDate(target.getUTCDate() - days);
  const targetKey = target.toISOString().slice(0, 10);

  const results: HoldingPerformance[] = [];
  for (const holding of holdings) {
    if (!Number.isFinite(holding.cmp) || holding.cmp <= 0) continue;
    const observations = (historyByTicker[holding.ticker] ?? [])
      .filter(
        (point) =>
          point.date &&
          /^\d{4}-\d{2}-\d{2}$/.test(point.date) &&
          Number.isFinite(point.price) &&
          point.price > 0
      )
      .sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));
    const anchor = range === "ALL"
      ? observations[0]
      : observations.filter((point) => (point.date ?? "") <= targetKey).at(-1);
    if (!anchor?.date || anchor.date >= targetDate) continue;

    const returnPct = ((holding.cmp - anchor.price) / anchor.price) * 100;
    results.push({
      ticker: holding.ticker,
      name: holding.name,
      sector: holding.sector,
      startDate: anchor.date,
      startPrice: anchor.price,
      currentPrice: holding.cmp,
      priceChange: holding.cmp - anchor.price,
      returnPct,
    });
  }
  return results.sort((a, b) => b.returnPct - a.returnPct);
}
