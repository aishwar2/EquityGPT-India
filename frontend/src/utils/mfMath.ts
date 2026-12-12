import type { MutualFundInvestment } from "@/store/useAppStore";

export interface MutualFundHoldingValuation {
  status: "ACTIVE" | "UPCOMING_SIP";
  total_units: number;
  total_invested: number;
  weighted_avg_nav: number | null;
  current_value: number;
  unrealized_pnl: number | null;
  absolute_return_pct: number | null;
  first_invested_date: string | null;
  holding_days: number | null;
  xirr: number | null;
  xirr_label: string;
  active_transactions: MutualFundInvestment[];
}

export interface MutualFundPortfolioValuation {
  current_value: number;
  invested: number;
  unrealized_pnl: number;
  return_pct: number | null;
  xirr: number | null;
}

export function getTodayIstDate(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function isoDate(value: string | Date): string | null {
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) return null;
    return value.toISOString().slice(0, 10);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
    ? value
    : null;
}

function yearsFrom(start: string, end: string): number {
  const startTime = Date.parse(`${start}T00:00:00.000Z`);
  const endTime = Date.parse(`${end}T00:00:00.000Z`);
  return (endTime - startTime) / (365 * 24 * 60 * 60 * 1000);
}

function daysBetween(start: string, end: string): number {
  const startTime = Date.parse(`${start}T00:00:00.000Z`);
  const endTime = Date.parse(`${end}T00:00:00.000Z`);
  return Math.floor((endTime - startTime) / (24 * 60 * 60 * 1000));
}

export function computeXirr(
  transactions: MutualFundInvestment[],
  currentValue: number,
  valuationDate: string | Date
): number | null {
  const endDate = isoDate(valuationDate);
  if (!endDate || !Number.isFinite(currentValue) || currentValue <= 0) return null;
  const activeTransactions = transactions.filter(
    (transaction) =>
      isoDate(transaction.date) !== null &&
      transaction.date <= endDate &&
      Number.isFinite(transaction.amount) &&
      transaction.amount > 0
  );
  if (activeTransactions.length === 0) return null;

  const firstDate = activeTransactions.reduce(
    (earliest, transaction) => transaction.date < earliest ? transaction.date : earliest,
    activeTransactions[0].date
  );
  if (yearsFrom(firstDate, endDate) <= 0) return null;
  const flows = [
    ...activeTransactions.map((transaction) => ({
      amount: -transaction.amount,
      years: yearsFrom(firstDate, transaction.date),
    })),
    { amount: currentValue, years: yearsFrom(firstDate, endDate) },
  ];
  if (!flows.some((flow) => flow.amount < 0) || !flows.some((flow) => flow.amount > 0)) return null;

  const npv = (rate: number) => {
    if (rate <= -1) return Number.POSITIVE_INFINITY;
    return flows.reduce(
      (sum, flow) => sum + flow.amount / Math.pow(1 + rate, flow.years),
      0
    );
  };
  const derivative = (rate: number) =>
    flows.reduce(
      (sum, flow) =>
        sum -
        (flow.years * flow.amount) /
          Math.pow(1 + rate, flow.years + 1),
      0
    );

  const tolerance = 1e-7;
  let rate = 0.12;
  for (let iteration = 0; iteration < 100; iteration += 1) {
    const value = npv(rate);
    if (!Number.isFinite(value)) break;
    if (Math.abs(value) <= tolerance) return Number.isFinite(rate) ? rate : null;
    const slope = derivative(rate);
    if (!Number.isFinite(slope) || Math.abs(slope) < Number.EPSILON) break;
    const candidate = rate - value / slope;
    if (!Number.isFinite(candidate) || candidate <= -0.99 || candidate >= 10) break;
    rate = candidate;
  }

  let low = -0.99;
  let high = 10;
  let lowValue = npv(low);
  let highValue = npv(high);
  if (!Number.isFinite(lowValue) || !Number.isFinite(highValue) || lowValue * highValue > 0) {
    return null;
  }
  for (let iteration = 0; iteration < 200; iteration += 1) {
    const mid = (low + high) / 2;
    const midValue = npv(mid);
    if (!Number.isFinite(midValue)) return null;
    if (Math.abs(midValue) <= tolerance || high - low <= tolerance) return mid;
    if ((lowValue < 0) === (midValue < 0)) {
      low = mid;
      lowValue = midValue;
    } else {
      high = mid;
      highValue = midValue;
    }
  }
  return Number.isFinite((low + high) / 2) ? (low + high) / 2 : null;
}

export function calculateMutualFundHolding(
  transactions: MutualFundInvestment[],
  latestNav: number,
  latestNavDate: string,
  today: string
): MutualFundHoldingValuation {
  const activeTransactions = transactions
    .filter((transaction) => {
      return (
        isoDate(transaction.date) !== null &&
        transaction.date <= today &&
        Number.isFinite(transaction.units) &&
        transaction.units > 0 &&
        Number.isFinite(transaction.amount) &&
        transaction.amount > 0
      );
    })
    .sort((a, b) => a.date.localeCompare(b.date));
  const totalUnits = activeTransactions.reduce((sum, transaction) => sum + transaction.units, 0);
  const totalInvested = activeTransactions.reduce((sum, transaction) => sum + transaction.amount, 0);
  const firstInvestedDate = activeTransactions[0]?.date ?? null;
  const validNav = Number.isFinite(latestNav) && latestNav > 0;
  const validNavDate = isoDate(latestNavDate);
  const currentValue = totalUnits > 0 && validNav ? totalUnits * latestNav : 0;
  const unrealizedPnl = totalInvested > 0 ? currentValue - totalInvested : null;
  const holdingDays =
    firstInvestedDate && validNavDate
      ? Math.max(0, daysBetween(firstInvestedDate, validNavDate))
      : null;
  const isUpcoming = totalUnits <= 0 || Boolean(firstInvestedDate && firstInvestedDate > today);
  const xirrLabel =
    !isUpcoming && holdingDays !== null && holdingDays < 30
      ? "Absolute Return (Holding < 30d)"
      : "Annualized XIRR";

  return {
    status: isUpcoming ? "UPCOMING_SIP" : "ACTIVE",
    total_units: totalUnits,
    total_invested: totalInvested,
    weighted_avg_nav: totalUnits > 0 ? totalInvested / totalUnits : null,
    current_value: currentValue,
    unrealized_pnl: unrealizedPnl,
    absolute_return_pct:
      unrealizedPnl !== null && totalInvested > 0
        ? (unrealizedPnl / totalInvested) * 100
        : null,
    first_invested_date: firstInvestedDate,
    holding_days: holdingDays,
    xirr:
      !isUpcoming && holdingDays !== null && holdingDays >= 30 && validNavDate
        ? computeXirr(activeTransactions, currentValue, validNavDate)
        : null,
    xirr_label: xirrLabel,
    active_transactions: activeTransactions,
  };
}

export function calculateMutualFundPortfolio(
  holdings: Array<{
    transactions: MutualFundInvestment[];
    latest_nav: number;
    latest_nav_date: string;
    today: string;
  }>
): MutualFundPortfolioValuation {
  const valuations = holdings.map((holding) =>
    calculateMutualFundHolding(
      holding.transactions,
      holding.latest_nav,
      holding.latest_nav_date,
      holding.today
    )
  );
  const active = valuations.filter((holding) => holding.status === "ACTIVE");
  const currentValue = active.reduce((sum, holding) => sum + holding.current_value, 0);
  const invested = active.reduce((sum, holding) => sum + holding.total_invested, 0);
  const transactions = active.flatMap((holding) => holding.active_transactions);
  const latestDate = holdings
    .filter((holding) => holding.latest_nav_date)
    .map((holding) => holding.latest_nav_date)
    .sort()
    .at(-1);
  const xirr = latestDate ? computeXirr(transactions, currentValue, latestDate) : null;
  const unrealizedPnl = currentValue - invested;

  return {
    current_value: currentValue,
    invested,
    unrealized_pnl: unrealizedPnl,
    return_pct: invested > 0 ? (unrealizedPnl / invested) * 100 : null,
    xirr,
  };
}
