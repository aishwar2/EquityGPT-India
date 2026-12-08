"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Bot,
  Briefcase,
  Flame,
  Newspaper,
  RefreshCw,
  Rocket,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { marketApi } from "@/lib/api";
import type { DashboardData, NewsItem } from "@/lib/types";
import { allotmentTone, cn, formatCrores, formatINR, formatSignedPct, ratingTone } from "@/lib/utils";

export default function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [newsItems, setNewsItems] = useState<NewsItem[]>([]);
  const [newsDate, setNewsDate] = useState<string | null>(null);
  const [newsFilter, setNewsFilter] = useState<string>("All");
  const [refreshingNews, setRefreshingNews] = useState(false);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function refreshDashboard() {
    const [dash, newsRes] = await Promise.all([
      marketApi.getDashboard(),
      marketApi.getNews(undefined, newsFilter !== "All" ? newsFilter : undefined),
    ]);
    setData(dash);
    setNewsItems(newsRes.items);
    if (newsRes.date) setNewsDate(newsRes.date);
  }

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [dash, newsRes] = await Promise.all([
          marketApi.getDashboard(),
          marketApi.getNews(),
        ]);
        if (!active) return;
        setData(dash);
        setNewsItems(newsRes.items);
        if (newsRes.date) setNewsDate(newsRes.date);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Failed to load market dashboard");
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  async function handleSyncLive() {
    setSyncing(true);
    setSyncNotice(null);
    try {
      const res = await marketApi.syncMarket(true);
      await refreshDashboard();
      setSyncNotice(
        res.stocks_updated > 0 || res.indices_updated > 0
          ? `Synced ${res.stocks_updated} NSE stocks, ${res.indices_updated} indices, ${res.news_added} new articles.`
          : "Upstream feed unreachable — serving latest persisted snapshot."
      );
    } catch (err) {
      setSyncNotice(err instanceof Error ? err.message : "Sync failed");
    } finally {
      setSyncing(false);
    }
  }

  async function handleSentimentFilter(sentiment: string) {
    setNewsFilter(sentiment);
    try {
      const res = await marketApi.getNews(undefined, sentiment);
      setNewsItems(res.items);
      if (res.date) setNewsDate(res.date);
    } catch {
      // keep existing items on transient error
    }
  }

  async function handleRefreshNews() {
    setRefreshingNews(true);
    try {
      const res = await marketApi.getNews(
        undefined,
        newsFilter !== "All" ? newsFilter : undefined,
        true
      );
      setNewsItems(res.items);
      if (res.date) setNewsDate(res.date);
    } finally {
      setRefreshingNews(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="glass-card h-28 rounded-2xl" />
          ))}
        </div>
        <div className="glass-card h-80 rounded-2xl" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <Card className="border-rose-500/30">
        <p className="text-sm text-rose-400">
          {error || "Unable to connect to MarketMitra AI backend API."}
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* Hero Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-400">
            <Sparkles className="h-3.5 w-3.5" />
            Institutional Indian Equity Intelligence
          </div>
          <h1 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight">
            Market Pulse & AI Command Center
          </h1>
          <p className="text-sm text-muted-foreground">
            Real-time NSE/BSE quant scoring, sector momentum, IPO GMP intelligence, and AI news sentiment.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={handleSyncLive} disabled={syncing} className="w-full sm:w-auto">
            <RefreshCw className={cn("h-4 w-4 text-emerald-400", syncing && "animate-spin")} />
            {syncing ? "Syncing..." : "Sync Live Data"}
          </Button>
          <Link href="/analysis?ticker=RELIANCE" className="w-full sm:w-auto">
            <Button variant="secondary" size="sm" className="w-full sm:w-auto">
              <TrendingUp className="h-4 w-4 text-emerald-400" />
              Analyze RELIANCE
            </Button>
          </Link>
          <Link href="/portfolio" className="w-full sm:w-auto">
            <Button variant="secondary" size="sm" className="w-full sm:w-auto">
              <Briefcase className="h-4 w-4 text-blue-400" />
              Portfolio CSV
            </Button>
          </Link>
          <Link href="/advisor" className="w-full sm:w-auto">
            <Button size="sm" className="w-full sm:w-auto">
              <Bot className="h-4 w-4" />
              Ask AI Advisor
            </Button>
          </Link>
        </div>
      </div>

      {syncNotice && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
          {syncNotice}
        </div>
      )}

      {/* Market Indices Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {data.indices.map((idx) => {
          const pos = idx.change_pct >= 0;
          return (
            <Card key={idx.name} className="relative overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {idx.name}
                </span>
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] sm:text-xs font-semibold",
                    pos ? "bg-emerald-500/15 text-emerald-400" : "bg-rose-500/15 text-rose-400"
                  )}
                >
                  {pos ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                  {formatSignedPct(idx.change_pct)}
                </span>
              </div>
              <p className="mt-2 text-lg sm:text-2xl font-bold font-mono tracking-tight truncate">
                {idx.value.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
              </p>
              <p className={cn("mt-1 text-[11px] sm:text-xs font-mono", pos ? "text-emerald-400" : "text-rose-400")}>
                {idx.change >= 0 ? "+" : ""}
                {idx.change.toFixed(2)} pts today
              </p>
            </Card>
          );
        })}
      </div>

      {/* Top AI Picks & Sector Heatmap */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <Card className="xl:col-span-2">
          <CardHeader>
            <div>
              <CardTitle className="text-base">Top AI-Scored Conviction Picks</CardTitle>
              <p className="text-xs text-muted-foreground">
                Ranked by Fundamental (35%), Growth (25%), Technical (20%), and Safety (20%)
              </p>
            </div>
            <Link href="/scanner" className="text-xs font-semibold text-emerald-400 hover:underline flex items-center gap-1">
              Full Scanner <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </CardHeader>

          {/* Mobile Card List */}
          <div className="space-y-2.5 md:hidden">
            {data.top_ai_picks.map((s) => (
              <Link
                key={s.ticker}
                href={`/analysis?ticker=${s.ticker}`}
                className="block rounded-xl border border-border/80 bg-background/40 p-3.5 hover:border-emerald-500/40 transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-foreground">{s.ticker}</span>
                      <Badge tone={ratingTone(s.ai_rating)}>{s.ai_rating}</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground truncate">
                      {s.name} · {s.sector}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-mono font-bold">{formatINR(s.cmp)}</p>
                    <p
                      className={cn(
                        "font-mono text-xs font-semibold",
                        s.day_change_pct >= 0 ? "text-emerald-400" : "text-rose-400"
                      )}
                    >
                      {formatSignedPct(s.day_change_pct)}
                    </p>
                  </div>
                </div>
                <div className="mt-2.5 pt-2 border-t border-border/60 flex items-center justify-between text-xs">
                  <span className="font-mono text-muted-foreground">
                    PE {s.pe_ratio.toFixed(1)}x · ROE {s.roe.toFixed(1)}%
                  </span>
                  <span className="font-mono font-bold text-emerald-400">
                    AI {s.ai_score?.toFixed(1)}/100
                  </span>
                </div>
              </Link>
            ))}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="pb-2.5 font-medium">Stock</th>
                  <th className="pb-2.5 font-medium text-right">CMP</th>
                  <th className="pb-2.5 font-medium text-right">1D Chg</th>
                  <th className="pb-2.5 font-medium text-right">PE / ROE</th>
                  <th className="pb-2.5 font-medium text-right">AI Score</th>
                  <th className="pb-2.5 font-medium text-right">Rating</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {data.top_ai_picks.map((s) => (
                  <tr key={s.ticker} className="hover:bg-secondary/35 transition-colors">
                    <td className="py-3">
                      <Link href={`/analysis?ticker=${s.ticker}`} className="group block">
                        <span className="font-bold text-foreground group-hover:text-emerald-400">
                          {s.ticker}
                        </span>
                        <span className="block text-xs text-muted-foreground truncate max-w-[190px]">
                          {s.name} · {s.sector}
                        </span>
                      </Link>
                    </td>
                    <td className="py-3 text-right font-mono font-semibold">{formatINR(s.cmp)}</td>
                    <td
                      className={cn(
                        "py-3 text-right font-mono text-xs font-semibold",
                        s.day_change_pct >= 0 ? "text-emerald-400" : "text-rose-400"
                      )}
                    >
                      {formatSignedPct(s.day_change_pct)}
                    </td>
                    <td className="py-3 text-right font-mono text-xs text-muted-foreground">
                      {s.pe_ratio.toFixed(1)}x / {s.roe.toFixed(1)}%
                    </td>
                    <td className="py-3 text-right font-mono font-bold text-emerald-400">
                      {s.ai_score?.toFixed(1)}/100
                    </td>
                    <td className="py-3 text-right">
                      <Badge tone={ratingTone(s.ai_rating)}>{s.ai_rating}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        {/* Sector Heatmap & Market Breadth */}
        <Card className="flex flex-col justify-between">
          <div>
            <CardHeader>
              <CardTitle className="text-base">Sector Momentum Heatmap</CardTitle>
              <Badge>
                {data.market_breadth.advances} Adv / {data.market_breadth.declines} Dec
              </Badge>
            </CardHeader>
            <div className="grid grid-cols-2 gap-2.5">
              {data.sector_heatmap.map((sec) => {
                const pos = sec.avg_change_pct >= 0;
                return (
                  <div
                    key={sec.sector}
                    className={cn(
                      "rounded-xl border p-3 transition-transform hover:scale-[1.01]",
                      pos
                        ? "border-emerald-500/25 bg-emerald-500/10"
                        : "border-rose-500/25 bg-rose-500/10"
                    )}
                  >
                    <p className="truncate text-xs font-semibold">{sec.sector}</p>
                    <div className="mt-1 flex items-center justify-between">
                      <span
                        className={cn(
                          "font-mono text-sm font-bold",
                          pos ? "text-emerald-400" : "text-rose-400"
                        )}
                      >
                        {formatSignedPct(sec.avg_change_pct)}
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        {sec.stock_count} stocks
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-5 rounded-xl border border-border bg-secondary/40 p-3.5">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="flex items-center gap-1.5">
                <Flame className="h-4 w-4 text-amber-400" />
                Top Daily Mover
              </span>
              {data.top_gainers[0] && (
                <Link
                  href={`/analysis?ticker=${data.top_gainers[0].ticker}`}
                  className="text-emerald-400 hover:underline"
                >
                  {data.top_gainers[0].ticker} ({formatSignedPct(data.top_gainers[0].day_change_pct)})
                </Link>
              )}
            </div>
          </div>
        </Card>
      </div>

      {/* AI News Engine & Open IPO Highlights */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <Card className="xl:col-span-2">
          <CardHeader className="flex-wrap gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Newspaper className="h-4 w-4 text-blue-400" />
              <CardTitle className="text-base">
                Today&apos;s AI News Engine (ET · Livemint · BS · NSE)
              </CardTitle>
              {newsDate && (
                <Badge tone="border-emerald-500/30 bg-emerald-500/15 text-emerald-400 text-[10px]">
                  {newsDate}
                </Badge>
              )}
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full">
              {["All", "Bullish", "Neutral", "Bearish"].map((tag) => (
                <button
                  key={tag}
                  onClick={() => handleSentimentFilter(tag)}
                  className={cn(
                    "rounded-lg px-2.5 py-1 text-xs font-medium transition-colors",
                    newsFilter === tag
                      ? "bg-emerald-500 text-slate-950 font-semibold"
                      : "bg-secondary text-muted-foreground hover:text-foreground"
                  )}
                >
                  {tag}
                </button>
              ))}
              <button
                type="button"
                onClick={handleRefreshNews}
                disabled={refreshingNews}
                title="Refresh today's market news"
                aria-label="Refresh today's market news"
                className="rounded-lg border border-border bg-secondary/70 p-1.5 text-muted-foreground hover:text-foreground disabled:opacity-50"
              >
                <RefreshCw className={cn("h-3.5 w-3.5", refreshingNews && "animate-spin")} />
              </button>
            </div>
          </CardHeader>

          <div className="space-y-3">
            {newsItems.slice(0, 5).map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-border/80 bg-background/40 p-3.5 hover:border-emerald-500/30 transition-colors"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span className="font-semibold text-foreground">{item.source}</span>
                    <span>·</span>
                    <span>
                      {new Date(item.published_at).toLocaleString("en-IN", {
                        day: "2-digit",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>
                  <Badge tone={ratingTone(item.sentiment)}>{item.sentiment}</Badge>
                </div>
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1.5 block text-sm font-semibold hover:text-emerald-400 transition-colors"
                >
                  {item.title}
                </a>
                <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                  <span className="font-semibold text-emerald-400">AI Summary: </span>
                  {item.ai_summary}
                </p>
                {item.related_tickers && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {item.related_tickers.split(",").map((t) => (
                      <Link
                        key={t}
                        href={`/analysis?ticker=${t.trim()}`}
                        className="rounded-md border border-border bg-secondary/70 px-2 py-0.5 text-[11px] font-mono font-semibold hover:border-emerald-500/50"
                      >
                        {t.trim()}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Rocket className="h-4 w-4 text-purple-400" />
              <CardTitle className="text-base">Live Open IPOs</CardTitle>
            </div>
            <Link href="/ipo" className="text-xs font-semibold text-emerald-400 hover:underline">
              All IPOs
            </Link>
          </CardHeader>

          <div className="space-y-3">
            {data.open_ipos.map((ipo) => {
              const allotment = ipo.allotment_chance || "Medium";
              return (
                <Link
                  key={ipo.id}
                  href={`/ipo?symbol=${encodeURIComponent(ipo.symbol)}`}
                  className="block rounded-xl border border-border/80 bg-background/40 p-3.5 space-y-2 hover:border-emerald-500/45 hover:bg-secondary/35 transition-all"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-foreground">{ipo.company}</p>
                      <p className="text-xs text-muted-foreground">{ipo.sector}</p>
                    </div>
                    <Badge tone={ratingTone(ipo.ipo_rating)}>{ipo.ipo_rating}</Badge>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-xs pt-1">
                    <div>
                      <p className="text-muted-foreground">Price Band</p>
                      <p className="font-mono font-semibold">
                        ₹{ipo.issue_price_min}-{ipo.issue_price_max}
                      </p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">GMP</p>
                      <p className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                        +₹{ipo.gmp} ({ipo.gmp_pct}%)
                      </p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Sub</p>
                      <p className="font-mono font-semibold">{ipo.total_subscription}x</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <Badge tone={allotmentTone(allotment)} className="text-[11px]">
                      Allotment: {allotment}
                    </Badge>
                    <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-0.5">
                      More info <ArrowUpRight className="h-3 w-3" />
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Issue Size: {formatCrores(ipo.issue_size_cr)} · Closes {ipo.close_date}
                  </p>
                </Link>
              );
            })}
          </div>
        </Card>
      </div>
    </div>
  );
}
