import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatINR(value: number, decimals = 2): string {
  const abs = Math.abs(value);
  const formatted = new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(abs);
  return `${value < 0 ? "-" : ""}₹${formatted}`;
}

export function formatCrores(valueCr: number): string {
  if (valueCr >= 100000) {
    return `₹${(valueCr / 100000).toFixed(2)}L Cr`;
  }
  return `₹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(valueCr)} Cr`;
}

export function formatSignedPct(value: number): string {
  return `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`;
}

export function ratingTone(rating?: string): string {
  const key = (rating || "").toLowerCase();
  if (key.includes("strong buy") || key === "buy" || key === "bullish" || key === "low risk") {
    return "bg-emerald-500/15 text-emerald-500 border-emerald-500/30";
  }
  if (key === "hold" || key === "neutral" || key === "medium risk") {
    return "bg-amber-500/15 text-amber-500 border-amber-500/30";
  }
  return "bg-rose-500/15 text-rose-500 border-rose-500/30";
}
