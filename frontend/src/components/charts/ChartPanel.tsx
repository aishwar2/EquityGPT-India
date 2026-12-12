"use client";

import { useEffect, useMemo, useState } from "react";

import { ChartToolbar, type ChartOptions, type ChartTimeframe } from "./ChartToolbar";
import { TradingGraph, type TradingChartPoint } from "./TradingGraph";
import { ChartOrderSheet } from "./ChartOrderSheet";
import type { StockPricePoint } from "@/lib/types";

function toPoint(point: StockPricePoint): TradingChartPoint {
  return {
    date: point.date,
    month: point.month,
    price: point.price,
    open: point.open,
    high: point.high,
    low: point.low,
    close: point.close,
    volume: point.volume,
    dma_50: point.dma_50,
    dma_200: point.dma_200,
    mid_band: point.mid_band,
  };
}

function aggregate(points: TradingChartPoint[], intervalMinutes: number | "week" | "month") {
  if (intervalMinutes === 1) return points;
  const grouped = new Map<string, TradingChartPoint>();
  for (const point of points) {
    const raw = point.month;
    const timeLabel = /^(\d{1,2}):(\d{2})$/.exec(raw);
    const date = new Date(point.date ?? raw);
    if (!timeLabel && Number.isNaN(date.getTime())) {
      grouped.set(raw, point);
      continue;
    }
    let key: string;
    if (timeLabel && typeof intervalMinutes === "number") {
      const minutes = Number(timeLabel[1]) * 60 + Number(timeLabel[2]);
      const bucket = Math.floor(minutes / intervalMinutes) * intervalMinutes;
      key = `${String(Math.floor(bucket / 60)).padStart(2, "0")}:${String(bucket % 60).padStart(2, "0")}`;
    } else if (intervalMinutes === "month") key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    else if (intervalMinutes === "week") {
      const monday = new Date(date);
      monday.setDate(date.getDate() - ((date.getDay() + 6) % 7));
      key = monday.toISOString().slice(0, 10);
    } else {
      const minutes = date.getHours() * 60 + date.getMinutes();
      const bucket = Math.floor(minutes / intervalMinutes) * intervalMinutes;
      key = `${date.toISOString().slice(0, 10)} ${String(Math.floor(bucket / 60)).padStart(2, "0")}:${String(bucket % 60).padStart(2, "0")}`;
    }
    const current = grouped.get(key);
    if (!current) {
      grouped.set(key, { ...point, month: key, open: point.open ?? point.price, high: point.high ?? point.price, low: point.low ?? point.price });
      continue;
    }
    current.close = point.close ?? point.price;
    current.price = current.close;
    current.high = Math.max(current.high ?? current.price, point.high ?? point.price);
    current.low = Math.min(current.low ?? current.price, point.low ?? point.price);
    current.volume = (current.volume ?? 0) + (point.volume ?? 0);
  }
  return [...grouped.values()];
}

export function ChartPanel({
  history,
  intraday1m,
  intraday5m,
  intradayLoading = false,
  ticker,
  exchange,
  livePrice,
  prevClose,
  activeTimeframe,
  liveTickEnabled = true,
  showMobileOrderBar = true,
  onTimeframeChange,
  onLiveTickChange,
}: {
  history: StockPricePoint[];
  intraday1m?: StockPricePoint[];
  intraday5m?: StockPricePoint[];
  intradayLoading?: boolean;
  ticker: string;
  exchange: string;
  livePrice: number;
  prevClose?: number;
  activeTimeframe?: ChartTimeframe;
  liveTickEnabled?: boolean;
  showMobileOrderBar?: boolean;
  onTimeframeChange?: (timeframe: ChartTimeframe) => void;
  onLiveTickChange?: (enabled: boolean) => void;
}) {
  const [options, setOptions] = useState<ChartOptions>({
    style: "candles",
    timeframe: activeTimeframe ?? "1m",
    vwap: false,
    ema20: false,
    ema50: true,
    bollinger: false,
    volume: true,
    rsi: false,
    tool: "crosshair",
    liveTick: true,
  });
  const [zoomResetVersion, setZoomResetVersion] = useState(0);
  const [clearDrawingsVersion, setClearDrawingsVersion] = useState(0);
  const resetZoom = () => setZoomResetVersion((current) => current + 1);
  const clearDrawings = () => setClearDrawingsVersion((current) => current + 1);

  useEffect(() => {
    if (activeTimeframe && activeTimeframe !== options.timeframe) {
      setOptions((current) => ({ ...current, timeframe: activeTimeframe }));
    }
  }, [activeTimeframe, options.timeframe]);

  useEffect(() => {
    setOptions((current) => current.liveTick === liveTickEnabled ? current : { ...current, liveTick: liveTickEnabled });
  }, [liveTickEnabled]);

  const chartData = useMemo(() => {
    const timeframe = options.timeframe;
    if (timeframe === "1m") return (intraday1m ?? []).map(toPoint);
    if (timeframe === "5m" || timeframe === "15m" || timeframe === "30m" || timeframe === "1H") {
      const source = (intraday5m ?? []).map(toPoint);
      const size = timeframe === "5m" ? 5 : timeframe === "15m" ? 15 : timeframe === "30m" ? 30 : 60;
      return aggregate(source, size);
    }
    const source = history.map(toPoint);
    if (timeframe === "1W") return aggregate(source, "week");
    if (timeframe === "1M") return aggregate(source, "month");
    return source;
  }, [history, intraday1m, intraday5m, options.timeframe]);

  function updateOptions(update: Partial<ChartOptions>) {
    setOptions((current) => ({ ...current, ...update }));
    if (update.timeframe) onTimeframeChange?.(update.timeframe);
  }

  return (
    <div className={`min-w-0 space-y-3 ${showMobileOrderBar ? "pb-16 md:pb-0" : ""}`}>
      <ChartToolbar
        options={options}
        onChange={updateOptions}
        onResetZoom={resetZoom}
        onClearDrawings={clearDrawings}
        onLiveTickChange={onLiveTickChange}
        hasLiveData={Boolean(intraday1m?.length || intraday5m?.length)}
      />
      {intradayLoading && chartData.length === 0 && options.timeframe !== "1D" && options.timeframe !== "1W" && options.timeframe !== "1M" ? (
        <div className="flex h-[270px] items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-500 sm:h-[340px]">Loading live interval data…</div>
      ) : (
        <TradingGraph
          data={chartData}
          options={options}
          onResetZoom={resetZoom}
          onClearDrawings={clearDrawings}
          zoomResetVersion={zoomResetVersion}
          clearDrawingsVersion={clearDrawingsVersion}
          prevClose={prevClose}
        />
      )}
      {showMobileOrderBar && <ChartOrderSheet ticker={ticker} exchange={exchange} livePrice={livePrice} />}
    </div>
  );
}
