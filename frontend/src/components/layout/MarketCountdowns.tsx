"use client";

import React, { useEffect, useState } from "react";
import { Clock } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  getAllMarketCountdowns,
  type MarketCountdownState,
} from "@/lib/marketHours";
import { cn } from "@/lib/utils";

function statusTone(status: MarketCountdownState["status"]): string {
  if (status === "OPEN") {
    return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35";
  }
  if (status === "PRE-OPEN") {
    return "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35";
  }
  return "bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30";
}

function statusDotColor(status: MarketCountdownState["status"]): string {
  if (status === "OPEN") return "bg-emerald-500 animate-pulse";
  if (status === "PRE-OPEN") return "bg-amber-500 animate-pulse";
  return "bg-slate-400";
}

export function MarketCountdowns({
  variant = "cards",
}: {
  variant?: "cards" | "compact" | "hours";
}) {
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), variant === "hours" ? 60_000 : 1000);
    return () => clearInterval(timer);
  }, [variant]);

  const markets = getAllMarketCountdowns(now);

  if (variant === "compact") {
    return (
      <div aria-label="Live market sessions" className="flex flex-wrap items-center gap-2">
        {markets.map((m) => (
          <div
            key={m.market}
            title={`${m.fullName} (${m.openTimeIst} – ${m.closeTimeIst})`}
            className="inline-flex items-center gap-2 rounded-full border border-border bg-card/70 px-3 py-1.5 text-[11px]"
          >
            <span className={cn("h-1.5 w-1.5 rounded-full shrink-0", statusDotColor(m.status))} />
            <span className="font-bold text-foreground">{m.market}</span>
            <span className="text-muted-foreground">{m.status}</span>
            <span className="font-mono font-semibold tabular-nums text-foreground">
              {m.status === "OPEN" ? "Closes" : "Opens"} {m.formattedCountdown}
            </span>
          </div>
        ))}
      </div>
    );
  }

  if (variant === "hours") {
    return (
      <section aria-label="Market opening and closing times" className="space-y-1.5">
        <div className="flex items-center gap-1.5 px-1 text-[11px] font-semibold text-muted-foreground">
          <Clock className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
          <h2>Market hours</h2>
          <span className="font-normal">· IST</span>
        </div>
        <div className="grid grid-cols-1 divide-y divide-border/70 rounded-xl border border-border/80 bg-card/70 px-3 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          {markets.map((market) => (
            <div
              key={market.market}
              title={`${market.fullName} · ${market.segment}`}
              className="flex items-center justify-between gap-3 py-2 sm:px-3"
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className={cn("h-2 w-2 shrink-0 rounded-full", statusDotColor(market.status))} />
                <div className="min-w-0">
                  <p className="text-xs font-bold">{market.market}</p>
                  <p className="text-[10px] text-muted-foreground">
                    {market.openTimeIst.replace(" IST", "")}–{market.closeTimeIst.replace(" IST", "")}
                  </p>
                </div>
              </div>
              <Badge tone={statusTone(market.status)} className="shrink-0 text-[9px]">
                  {market.status}
              </Badge>
            </div>
          ))}
        </div>
      </section>
    );
  }

  return (
    <section aria-label="Live Market Opening and Closing Countdowns" className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Clock className="h-4 w-4 text-sky-600 dark:text-sky-400" />
          <h2 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-muted-foreground">
            Live Market Sessions &amp; Countdowns (NSE · BSE · MCX)
          </h2>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4">
        {markets.map((m) => (
          <Card
            key={m.market}
            className={cn(
              "relative overflow-hidden p-4 border-t-4 transition-all",
              m.status === "OPEN"
                ? "border-t-emerald-500"
                : m.status === "PRE-OPEN"
                  ? "border-t-amber-500"
                  : "border-t-slate-400"
            )}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-base font-extrabold tracking-tight text-foreground">
                    {m.market}
                  </span>
                  <span className="text-[11px] font-medium text-muted-foreground">
                    {m.segment}
                  </span>
                </div>
                <p className="text-[11px] text-muted-foreground">{m.fullName}</p>
              </div>
              <Badge tone={statusTone(m.status)} className="shrink-0 gap-1.5 font-mono text-[10px]">
                <span className={cn("h-1.5 w-1.5 rounded-full", statusDotColor(m.status))} />
                {m.status}
              </Badge>
            </div>

            <div className="mt-3 flex items-baseline justify-between gap-2 rounded-xl border border-border bg-background/70 px-3 py-2.5">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {m.countdownLabel}
                </p>
                <p className="text-[10px] text-muted-foreground">{m.nextEventIst}</p>
              </div>
              <p
                className={cn(
                  "font-mono text-xl sm:text-2xl font-extrabold tracking-tight tabular-nums",
                  m.status === "OPEN"
                    ? "text-emerald-600 dark:text-emerald-400"
                    : m.status === "PRE-OPEN"
                      ? "text-amber-600 dark:text-amber-400"
                      : "text-foreground"
                )}
              >
                {m.formattedCountdown}
              </p>
            </div>

            <div className="mt-2.5 space-y-1">
              <div className="flex items-center justify-between text-[11px] font-mono text-muted-foreground">
                <span>Open: {m.openTimeIst}</span>
                <span>Close: {m.closeTimeIst}</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-secondary overflow-hidden">
                <div
                  className={cn(
                    "h-full rounded-full transition-all duration-500",
                    m.status === "OPEN" ? "bg-emerald-500" : "bg-slate-400/50"
                  )}
                  style={{ width: `${m.status === "OPEN" ? m.progressPct : 0}%` }}
                />
              </div>
            </div>
          </Card>
        ))}
      </div>
    </section>
  );
}
