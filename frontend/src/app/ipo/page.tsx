"use client";

import React, { useEffect, useState } from "react";
import { Calendar, Rocket, ShieldAlert, TrendingUp } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { marketApi } from "@/lib/api";
import type { IPOItem } from "@/lib/types";
import { cn, formatCrores, formatINR, ratingTone } from "@/lib/utils";

export default function IPOTrackerPage() {
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [items, setItems] = useState<IPOItem[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const res = await marketApi.listIpos(statusFilter);
        if (!active) return;
        setItems(res.items);
        if (statusFilter === "all") setCounts(res.counts);
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [statusFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Rocket className="h-6 w-6 text-emerald-400" />
            Indian IPO Tracker &amp; GMP Intelligence
          </h1>
          <p className="text-sm text-muted-foreground">
            Track Upcoming, Open, and Closed NSE/BSE mainboard IPOs with live Grey Market Premium,
            QIB/NII/Retail subscription &amp; AI Risk Ratings.
          </p>
        </div>

        <div className="flex gap-1.5 rounded-xl border border-border bg-card p-1">
          {[
            { key: "all", label: "All IPOs" },
            { key: "open", label: `Open (${counts.open ?? ""})` },
            { key: "upcoming", label: `Upcoming (${counts.upcoming ?? ""})` },
            { key: "closed", label: `Closed (${counts.closed ?? ""})` },
          ].map((tab) => (
            <button
              key={tab.key}
              onClick={() => setStatusFilter(tab.key)}
              className={cn(
                "rounded-lg px-3 py-1.5 text-xs font-semibold transition-all",
                statusFilter === tab.key
                  ? "bg-emerald-500 text-slate-950"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="glass-card h-56 rounded-2xl animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {items.map((ipo) => (
            <Card key={ipo.id} className="flex flex-col justify-between space-y-4">
              <div>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <Badge className="uppercase font-mono">{ipo.status}</Badge>
                      <span className="text-xs text-muted-foreground">{ipo.sector}</span>
                    </div>
                    <h2 className="mt-2 text-lg font-bold">{ipo.company}</h2>
                    <p className="text-xs font-mono text-muted-foreground">
                      Symbol: {ipo.symbol} · Issue Size: {formatCrores(ipo.issue_size_cr)}
                    </p>
                  </div>

                  <Badge tone={ratingTone(ipo.ipo_rating)} className="px-3 py-1">
                    <ShieldAlert className="h-3.5 w-3.5" />
                    {ipo.ipo_rating}
                  </Badge>
                </div>

                <p className="mt-3 text-xs text-muted-foreground leading-relaxed">
                  {ipo.fundamentals_note}
                </p>

                {/* Key Metrics Grid */}
                <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="rounded-xl border border-border bg-background/50 p-2.5">
                    <p className="text-[11px] text-muted-foreground">Issue Price</p>
                    <p className="mt-0.5 font-mono text-xs font-bold">
                      ₹{ipo.issue_price_min} – ₹{ipo.issue_price_max}
                    </p>
                  </div>
                  <div className="rounded-xl border border-border bg-background/50 p-2.5">
                    <p className="text-[11px] text-muted-foreground">Lot Size / Min Inv</p>
                    <p className="mt-0.5 font-mono text-xs font-bold">
                      {ipo.lot_size} sh · {formatINR(ipo.min_investment, 0)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-border bg-background/50 p-2.5">
                    <p className="text-[11px] text-muted-foreground">GMP (Est. Gain)</p>
                    <p className="mt-0.5 font-mono text-xs font-bold text-emerald-400">
                      +₹{ipo.gmp} (+{ipo.gmp_pct}%)
                    </p>
                  </div>
                  <div className="rounded-xl border border-border bg-background/50 p-2.5">
                    <p className="text-[11px] text-muted-foreground">Listing Date</p>
                    <p className="mt-0.5 font-mono text-xs font-bold flex items-center gap-1">
                      <Calendar className="h-3 w-3 text-blue-400" />
                      {ipo.listing_date}
                    </p>
                  </div>
                </div>
              </div>

              {/* Subscription Bars */}
              <div className="rounded-xl border border-border bg-secondary/40 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-2">
                  <span className="font-semibold flex items-center gap-1.5">
                    <TrendingUp className="h-3.5 w-3.5 text-emerald-400" />
                    Subscription Status
                  </span>
                  <span className="font-mono font-bold">
                    Total: {ipo.total_subscription.toFixed(1)}x
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-3 text-xs font-mono">
                  <div>
                    <span className="text-muted-foreground font-sans">QIB: </span>
                    <span className="font-bold">{ipo.qib_subscription.toFixed(1)}x</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground font-sans">NII: </span>
                    <span className="font-bold">{ipo.nii_subscription.toFixed(1)}x</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground font-sans">Retail: </span>
                    <span className="font-bold">{ipo.retail_subscription.toFixed(1)}x</span>
                  </div>
                </div>
                <p className="mt-2 text-[11px] font-medium text-emerald-400">
                  AI Verdict: {ipo.ai_verdict} · Est. Listing: {formatINR(ipo.estimated_listing_price)}
                </p>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
