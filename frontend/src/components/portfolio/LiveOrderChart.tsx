"use client";

import { useCallback, useEffect, useState } from "react";

import { ChartPanel } from "@/components/charts/ChartPanel";
import type { ChartTimeframe } from "@/components/charts/ChartToolbar";
import { marketApi } from "@/lib/api";
import type { IntradayChartData, MarketSearchItem, StockAnalysisData } from "@/lib/types";

type EquityExchange = "NSE" | "BSE";

function isEquityExchange(exchange: string): exchange is EquityExchange {
  return exchange === "NSE" || exchange === "BSE";
}

export function LiveOrderChart({ stock, livePrice }: { stock: MarketSearchItem; livePrice: number }) {
  const [analysis, setAnalysis] = useState<StockAnalysisData | null>(null);
  const [oneMinute, setOneMinute] = useState<IntradayChartData | null>(null);
  const [fiveMinute, setFiveMinute] = useState<IntradayChartData | null>(null);
  const [timeframe, setTimeframe] = useState<ChartTimeframe>("1m");
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const exchange = isEquityExchange(stock.exchange) ? stock.exchange : null;

  const refreshBars = useCallback(async (interval: "1m" | "1D", background = false) => {
    if (!exchange) return;
    if (background) setRefreshing(true);
    setError("");
    try {
      const result = await marketApi.getStockIntraday(stock.ticker, exchange, interval);
      if (interval === "1m") setOneMinute(result);
      else setFiveMinute(result);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to refresh chart data.");
    } finally {
      if (background) setRefreshing(false);
    }
  }, [exchange, stock.ticker]);

  useEffect(() => {
    if (!exchange) {
      setError("Live chart data is available for NSE and BSE equities.");
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setError("");
    setAnalysis(null);
    setOneMinute(null);
    setFiveMinute(null);
    Promise.allSettled([
      marketApi.analyzeStock(stock.ticker, exchange).then((result) => {
        if (active) setAnalysis(result);
      }),
      marketApi.getStockIntraday(stock.ticker, exchange, "1m").then((result) => {
        if (active) setOneMinute(result);
      }),
      marketApi.getStockIntraday(stock.ticker, exchange, "1D").then((result) => {
        if (active) setFiveMinute(result);
      }),
    ]).then((results) => {
      if (!active) return;
      const failed = results.filter((result) => result.status === "rejected");
      if (failed.length) setError("Some chart feeds are unavailable; showing the data that loaded.");
      setLoading(false);
    });
    return () => { active = false; };
  }, [exchange, stock.ticker]);

  useEffect(() => {
    const intraday = timeframe === "1m" || timeframe === "5m" || timeframe === "15m" || timeframe === "30m" || timeframe === "1H";
    if (!autoRefresh || !intraday || !exchange) return;
    const interval: "1m" | "1D" = timeframe === "1m" ? "1m" : "1D";
    const timer = window.setInterval(() => void refreshBars(interval, true), 15_000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, exchange, refreshBars, timeframe]);

  return (
    <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-2.5">
      <header className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h4 className="truncate text-xs font-bold text-slate-900">{stock.ticker} · Market chart</h4>
          <p className="text-[10px] text-slate-500">{refreshing ? "Refreshing 15-second feed…" : "Broker order quote is refreshed separately before submission."}</p>
        </div>
        {loading && <span className="shrink-0 text-[10px] text-slate-500">Loading…</span>}
      </header>
      {error && <p role="status" className="text-[10px] text-amber-700">{error}</p>}
      {analysis && exchange ? (
        <ChartPanel
          history={analysis.price_history}
          intraday1m={oneMinute?.points}
          intraday5m={fiveMinute?.points}
          intradayLoading={loading || refreshing}
          ticker={stock.ticker}
          exchange={exchange}
          livePrice={livePrice}
          prevClose={analysis.stock.prev_close}
          activeTimeframe={timeframe}
          liveTickEnabled={autoRefresh}
          showMobileOrderBar={false}
          onLiveTickChange={setAutoRefresh}
          onTimeframeChange={setTimeframe}
        />
      ) : !loading && <p className="py-5 text-center text-xs text-slate-500">Chart data unavailable.</p>}
    </section>
  );
}
