import type { MutualFundInvestment } from "@/store/useAppStore";
import { computeXirr } from "@/utils/mfMath";

export function calculateXirr(
  investments: MutualFundInvestment[],
  investedAmount: number,
  currentValue: number,
  asOfDate: Date = new Date()
): number | null {
  const recordedAmount = investments.reduce((sum, investment) => sum + investment.amount, 0);
  if (
    !investments.length ||
    !Number.isFinite(investedAmount) ||
    !Number.isFinite(currentValue) ||
    currentValue <= 0 ||
    Math.abs(recordedAmount - investedAmount) > 0.01
  ) {
    return null;
  }
  return computeXirr(investments, currentValue, asOfDate);
}

export function getNextSipDate(sipDay: number, referenceDate: Date = new Date()): string | null {
  if (!Number.isInteger(sipDay) || sipDay < 1 || sipDay > 31 || !Number.isFinite(referenceDate.getTime())) {
    return null;
  }

  const dateParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(referenceDate);
  let year = Number(dateParts.find((part) => part.type === "year")?.value);
  let month = Number(dateParts.find((part) => part.type === "month")?.value);
  const today = Number(dateParts.find((part) => part.type === "day")?.value);
  let dueDay = Math.min(sipDay, new Date(Date.UTC(year, month, 0)).getUTCDate());

  if (dueDay < today) {
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
    dueDay = Math.min(sipDay, new Date(Date.UTC(year, month, 0)).getUTCDate());
  }

  return `${year}-${String(month).padStart(2, "0")}-${String(dueDay).padStart(2, "0")}`;
}

export function formatSipDate(value: string): string {
  const date = new Date(`${value}T00:00:00+05:30`);
  if (!Number.isFinite(date.getTime())) return "—";

  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}
