"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Clock,
  Filter,
  Newspaper,
  RefreshCw,
  Search,
  Sparkles,
  TrendingDown,
  TrendingUp,
  X,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { marketApi } from "@/lib/api";
import type { NewsItem } from "@/lib/types";
import { cn, ratingTone } from "@/lib/utils";

const SENTIMENT_OPTIONS = ["All", "Bullish", "Neutral", "Bearish"] as const;

export default function NewsPage() {
  const [items, setItems] = useState<NewsItem[]>([]);
  const [sources, setSources] = useState<string[]>([]);
  const [sourceCounts, setSourceCounts] = useState<Record<string, number>>({});
  const [sentimentSummary, setSentimentSummary] = useState({
    bullish: 0,
    bearish: 0,
    neutral: 0,
  });
  const [newsDate, setNewsDate] = useState<string>("");

  const [selectedSource, setSelectedSource] = useState<string>("All");
  const [selectedSentiment, setSelectedSentiment] = useState<string>("All");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [todayOnly, setTodayOnly] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(true);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedArticle, setSelectedArticle] = useState<NewsItem | null>(null);

  async function fetchNews(opts?: { refresh?: boolean }) {
    setError(null);
    const res = await marketApi.getNews(
      selectedSource !== "All" ? selectedSource : undefined,
      selectedSentiment !== "All" ? selectedSentiment : undefined,
      Boolean(opts?.refresh),
      {
        q: searchQuery.trim() || undefined,
        todayOnly,
        limit: 60,
      }
    );
    setItems(res.items);
    setSources(res.sources || []);
    setSourceCounts(res.source_counts || {});
    setSentimentSummary(res.sentiment_summary || { bullish: 0, bearish: 0, neutral: 0 });
    if (res.date) setNewsDate(res.date);
  }

  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await marketApi.getNews(
          selectedSource !== "All" ? selectedSource : undefined,
          selectedSentiment !== "All" ? selectedSentiment : undefined,
          false,
          {
            q: searchQuery.trim() || undefined,
            todayOnly,
            limit: 60,
          }
        );
        if (!active) return;
        setItems(res.items);
        setSources(res.sources || []);
        setSourceCounts(res.source_counts || {});
        setSentimentSummary(res.sentiment_summary || { bullish: 0, bearish: 0, neutral: 0 });
        if (res.date) setNewsDate(res.date);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Failed to load market news");
      } finally {
        if (active) setLoading(false);
      }
    }, 180);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [selectedSource, selectedSentiment, searchQuery, todayOnly]);

  async function handleSyncLive() {
    setSyncing(true);
    setNotice(null);
    setError(null);
    try {
      const res = await marketApi.syncNews(60);
      await fetchNews({ refresh: false });
      setNotice(
        res.added && res.added > 0
          ? `Synced ${res.added} fresh live market articles across Indian financial feeds.`
          : `Feeds up to date (${res.total} live articles loaded).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to sync live news feeds");
    } finally {
      setSyncing(false);
    }
  }

  const moodStats = useMemo(() => {
    const total = sentimentSummary.bullish + sentimentSummary.bearish + sentimentSummary.neutral;
    const bullPct = total > 0 ? Math.round((sentimentSummary.bullish / total) * 100) : 0;
    const bearPct = total > 0 ? Math.round((sentimentSummary.bearish / total) * 100) : 0;
    const mood =
      sentimentSummary.bullish > sentimentSummary.bearish + 1
        ? "Bullish"
        : sentimentSummary.bearish > sentimentSummary.bullish + 1
          ? "Bearish"
          : "Neutral";
    return { total, bullPct, bearPct, mood };
  }, [sentimentSummary]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-sky-500/30 bg-sky-500/10 px-3 py-1 text-xs font-semibold text-sky-700 dark:text-sky-300">
            <Sparkles className="h-3.5 w-3.5" />
            Live AI News Aggregator · ET · Livemint · CNBC TV18 · BusinessLine
          </div>
          <h1 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight flex items-center gap-2">
            <Newspaper className="h-6 w-6 text-sky-600 dark:text-sky-400" />
            Indian Market News &amp; AI Sentiment
          </h1>
          <p className="text-sm text-muted-foreground">
            Real-time financial headlines tagged with AI sentiment, executive takeaways, and linked NSE/BSE tickers.
            {newsDate ? ` · IST Date: ${newsDate}` : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setTodayOnly((prev) => !prev)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-all",
              todayOnly
                ? "border-sky-500/40 bg-sky-500/15 text-sky-700 dark:text-sky-300"
                : "border-border bg-card text-muted-foreground hover:text-foreground"
            )}
          >
            <Clock className="h-3.5 w-3.5" />
            {todayOnly ? "Today's IST News" : "All Recent News"}
          </button>

          <Button onClick={handleSyncLive} disabled={syncing} size="sm" className="gap-1.5">
            <RefreshCw className={cn("h-3.5 w-3.5", syncing && "animate-spin")} />
            {syncing ? "Syncing Feeds..." : "Sync Live News"}
          </Button>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-2.5 text-xs font-medium text-sky-800 dark:text-sky-300">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-400">
          {error}
        </div>
      )}

      {/* Sentiment KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <Card className="p-4 border-sky-500/25">
          <p className="text-xs font-semibold text-muted-foreground">Overall News Mood</p>
          <div className="mt-1.5 flex items-center gap-2">
            <Badge tone={ratingTone(moodStats.mood)} className="text-sm px-2.5 py-0.5 font-bold">
              {moodStats.mood}
            </Badge>
            <span className="text-xs font-mono text-muted-foreground">{moodStats.total} articles</span>
          </div>
        </Card>
        <Card className="p-4 border-emerald-500/25">
          <p className="text-xs font-semibold text-muted-foreground">Bullish Headlines</p>
          <p className="mt-1 flex items-center gap-2 text-2xl font-extrabold font-mono text-emerald-600 dark:text-emerald-400">
            <TrendingUp className="h-5 w-5" />
            {sentimentSummary.bullish}
            <span className="text-xs font-semibold text-muted-foreground">({moodStats.bullPct}%)</span>
          </p>
        </Card>
        <Card className="p-4 border-rose-500/25">
          <p className="text-xs font-semibold text-muted-foreground">Bearish Headlines</p>
          <p className="mt-1 flex items-center gap-2 text-2xl font-extrabold font-mono text-rose-600 dark:text-rose-400">
            <TrendingDown className="h-5 w-5" />
            {sentimentSummary.bearish}
            <span className="text-xs font-semibold text-muted-foreground">({moodStats.bearPct}%)</span>
          </p>
        </Card>
        <Card className="p-4 border-amber-500/25">
          <p className="text-xs font-semibold text-muted-foreground">Neutral / Macro</p>
          <p className="mt-1 text-2xl font-extrabold font-mono text-amber-600 dark:text-amber-400">
            {sentimentSummary.neutral}
            <span className="ml-2 text-xs font-sans font-semibold text-muted-foreground">
              {Object.keys(sourceCounts).length || sources.length} active sources
            </span>
          </p>
        </Card>
      </div>

      {/* Filter & Search Bar */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground">
              <Filter className="h-3.5 w-3.5" />
              Sentiment:
            </span>
            {SENTIMENT_OPTIONS.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => setSelectedSentiment(tag)}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
                  selectedSentiment === tag
                    ? "bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950"
                    : "bg-secondary text-muted-foreground hover:text-foreground"
                )}
              >
                {tag}
              </button>
            ))}
          </div>

          <div className="relative w-full lg:w-80">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search news, IPO, RBI, or ticker (RELIANCE, TCS...)"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9"
            />
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1">
          <span className="text-xs font-semibold text-muted-foreground shrink-0 mr-1">Sources:</span>
          {["All", ...sources].map((src) => (
            <button
              key={src}
              type="button"
              onClick={() => setSelectedSource(src)}
              className={cn(
                "whitespace-nowrap rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors",
                selectedSource === src
                  ? "border-sky-500/40 bg-sky-500/15 text-sky-700 dark:text-sky-300 font-semibold"
                  : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
              )}
            >
              {src}
              {src !== "All" && sourceCounts[src] ? ` (${sourceCounts[src]})` : ""}
            </button>
          ))}
        </div>
      </Card>

      {/* News Feed Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="glass-card h-48 rounded-2xl animate-pulse" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <Card className="p-8 text-center space-y-2">
          <p className="text-sm font-semibold">No articles match your current filter.</p>
          <p className="text-xs text-muted-foreground">
            Try clearing your search, switching to All Recent News, or clicking Sync Live News.
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {items.map((item) => {
            const tickers =
              item.tickers && item.tickers.length > 0
                ? item.tickers
                : item.related_tickers
                    .split(",")
                    .map((t) => t.trim())
                    .filter(Boolean);

            return (
              <Card
                key={item.id}
                role="button"
                tabIndex={0}
                onClick={() => setSelectedArticle(item)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSelectedArticle(item);
                  }
                }}
                className="group flex flex-col justify-between space-y-3 cursor-pointer hover:border-sky-500/50 hover:shadow-xl transition-all"
              >
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Badge className="text-[11px] font-semibold">{item.source}</Badge>
                      <span>
                        {new Date(item.published_at).toLocaleString("en-IN", {
                          day: "2-digit",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Badge tone={ratingTone(item.sentiment)}>{item.sentiment}</Badge>
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {item.sentiment_score >= 0 ? "+" : ""}
                        {item.sentiment_score.toFixed(2)}
                      </span>
                    </div>
                  </div>

                  <h2 className="text-base font-bold leading-snug text-foreground group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-colors">
                    {item.title}
                    <ArrowUpRight className="inline-block ml-1 h-3.5 w-3.5 opacity-60 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                  </h2>

                  {item.raw_summary && item.raw_summary !== item.title && (
                    <p className="text-xs text-muted-foreground leading-relaxed line-clamp-2">
                      {item.raw_summary}
                    </p>
                  )}

                  <div className="rounded-xl border border-sky-500/20 bg-sky-500/5 px-3 py-2 text-xs leading-relaxed">
                    <span className="font-semibold text-sky-700 dark:text-sky-400">AI Takeaway: </span>
                    <span className="text-foreground/90">{item.ai_summary}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/60">
                  <div className="flex flex-wrap gap-1.5">
                    {tickers.length > 0 ? (
                      tickers.map((ticker) => (
                        <Link
                          key={ticker}
                          href={`/analysis?ticker=${encodeURIComponent(ticker)}`}
                          onClick={(e) => e.stopPropagation()}
                          className="rounded-md border border-border bg-secondary/70 px-2 py-0.5 text-[11px] font-mono font-semibold hover:border-sky-500/50 hover:text-sky-600 dark:hover:text-sky-400"
                        >
                          {ticker}
                        </Link>
                      ))
                    ) : (
                      <span className="text-[11px] text-muted-foreground">Macro / Market-Wide</span>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-semibold text-muted-foreground group-hover:text-foreground">
                      Quick Read
                    </span>
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline inline-flex items-center gap-1"
                    >
                      Source <ArrowUpRight className="h-3 w-3" />
                    </a>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Clickable News Reader & AI Impact Modal */}
      {selectedArticle && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm"
          onClick={() => setSelectedArticle(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="news-modal-title"
            className="glass-card relative w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-2xl p-5 sm:p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setSelectedArticle(null)}
              aria-label="Close news reader"
              className="absolute right-4 top-4 rounded-xl border border-border bg-background/80 p-2 text-muted-foreground hover:text-foreground hover:bg-secondary"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="pr-10 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge className="text-xs font-semibold">{selectedArticle.source}</Badge>
                <Badge tone={ratingTone(selectedArticle.sentiment)}>{selectedArticle.sentiment}</Badge>
                <span className="font-mono text-xs text-muted-foreground">
                  Score: {selectedArticle.sentiment_score >= 0 ? "+" : ""}
                  {selectedArticle.sentiment_score.toFixed(2)}
                </span>
                <span className="text-xs text-muted-foreground">
                  ·{" "}
                  {new Date(selectedArticle.published_at).toLocaleString("en-IN", {
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              </div>
              <h2 id="news-modal-title" className="text-xl font-extrabold leading-snug text-foreground">
                {selectedArticle.title}
              </h2>
            </div>

            <div className="rounded-xl border border-sky-500/25 bg-sky-500/10 p-4 space-y-1.5">
              <p className="text-xs font-bold text-sky-700 dark:text-sky-300 flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5" />
                MarketMitra AI Takeaway
              </p>
              <p className="text-sm leading-relaxed text-foreground">{selectedArticle.ai_summary}</p>
            </div>

            {selectedArticle.raw_summary && (
              <div className="rounded-xl border border-border bg-background/60 p-4 space-y-1.5">
                <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                  Full Headline Summary
                </p>
                <p className="text-sm leading-relaxed text-foreground/90">
                  {selectedArticle.raw_summary}
                </p>
              </div>
            )}

            {selectedArticle.related_tickers && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-muted-foreground">
                  Related Stocks (Click to open Analysis Cockpit):
                </p>
                <div className="flex flex-wrap gap-2">
                  {selectedArticle.related_tickers
                    .split(",")
                    .map((t) => t.trim())
                    .filter(Boolean)
                    .map((ticker) => (
                      <Link
                        key={ticker}
                        href={`/analysis?ticker=${encodeURIComponent(ticker)}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-border bg-secondary px-3 py-1.5 text-xs font-mono font-bold hover:border-sky-500/50 hover:text-sky-600 dark:hover:text-sky-400"
                      >
                        {ticker}
                        <ArrowUpRight className="h-3 w-3" />
                      </Link>
                    ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
              <Button variant="outline" size="sm" onClick={() => setSelectedArticle(null)}>
                Close
              </Button>
              <a
                href={selectedArticle.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-bold text-white hover:bg-sky-700 transition-colors"
              >
                Read Full Article on {selectedArticle.source}
                <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
