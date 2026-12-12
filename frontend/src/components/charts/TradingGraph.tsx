"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Area,
  Bar,
  Brush,
  Cell,
  ComposedChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ChartOptions } from "./ChartToolbar";
import { formatINR } from "@/lib/utils";

export interface TradingChartPoint {
  date?: string;
  month: string;
  price: number;
  open?: number;
  high?: number;
  low?: number;
  close?: number;
  volume?: number;
  dma_50?: number;
  dma_200?: number;
  mid_band?: number;
}

interface ComputedPoint extends TradingChartPoint {
  candle_open: number;
  candle_high: number;
  candle_low: number;
  candle_close: number;
  candle_range: [number, number];
  ema20: number;
  ema50: number;
  vwap: number;
  bb_mid: number;
  bb_upper: number;
  bb_lower: number;
  rsi14: number;
}

function calculateSeries(source: TradingChartPoint[], heikinAshi: boolean): ComputedPoint[] {
  let previousHaOpen = 0;
  let previousHaClose = 0;
  let cumulativeValue = 0;
  let cumulativeVolume = 0;
  let ema20 = source[0]?.close ?? source[0]?.price ?? 0;
  let ema50 = ema20;
  const closes: number[] = [];

  return source.map((point, index) => {
    const close = point.close ?? point.price;
    const open = point.open ?? close;
    const high = point.high ?? Math.max(open, close);
    const low = point.low ?? Math.min(open, close);
    const haClose = (open + high + low + close) / 4;
    const haOpen = index === 0 ? (open + close) / 2 : (previousHaOpen + previousHaClose) / 2;
    previousHaOpen = haOpen;
    previousHaClose = haClose;
    const candleOpen = heikinAshi ? haOpen : open;
    const candleClose = heikinAshi ? haClose : close;
    const candleHigh = heikinAshi ? Math.max(high, candleOpen, candleClose) : high;
    const candleLow = heikinAshi ? Math.min(low, candleOpen, candleClose) : low;

    const volume = Number.isFinite(point.volume) ? Math.max(0, point.volume ?? 0) : 0;
    cumulativeValue += ((high + low + close) / 3) * volume;
    cumulativeVolume += volume;
    const typicalClose = close;
    closes.push(typicalClose);
    const average = closes.slice(-20).reduce((sum, value) => sum + value, 0) / Math.min(closes.length, 20);
    const deviation = Math.sqrt(closes.slice(-20).reduce((sum, value) => sum + (value - average) ** 2, 0) / Math.min(closes.length, 20));
    const gains: number[] = [];
    const losses: number[] = [];
    for (let cursor = Math.max(1, closes.length - 14); cursor < closes.length; cursor += 1) {
      const difference = closes[cursor] - closes[cursor - 1];
      if (difference >= 0) gains.push(difference);
      else losses.push(Math.abs(difference));
    }
    const avgGain = gains.reduce((sum, value) => sum + value, 0) / 14;
    const avgLoss = losses.reduce((sum, value) => sum + value, 0) / 14;
    const rsi14 = avgLoss === 0 ? (avgGain === 0 ? 50 : 100) : 100 - 100 / (1 + avgGain / avgLoss);
    ema20 += (2 / 21) * (close - ema20);
    ema50 += (2 / 51) * (close - ema50);

    return {
      ...point,
      candle_open: candleOpen,
      candle_high: candleHigh,
      candle_low: candleLow,
      candle_close: candleClose,
      candle_range: [candleLow, candleHigh],
      ema20,
      ema50,
      vwap: cumulativeVolume > 0 ? cumulativeValue / cumulativeVolume : close,
      bb_mid: average,
      bb_upper: average + 2 * deviation,
      bb_lower: average - 2 * deviation,
      rsi14,
    };
  });
}

function CandleShape({
  x = 0,
  y = 0,
  width = 8,
  height = 0,
  payload,
  hollow = false,
}: {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  payload?: ComputedPoint;
  hollow?: boolean;
}) {
  if (!payload) return null;
  const isUp = payload.candle_close >= payload.candle_open;
  const color = isUp ? "#10B981" : "#EF4444";
  const span = Math.max(payload.candle_high - payload.candle_low, 0.0001);
  const scale = height / span;
  const bodyTop = y + (payload.candle_high - Math.max(payload.candle_open, payload.candle_close)) * scale;
  const bodyBottom = y + (payload.candle_high - Math.min(payload.candle_open, payload.candle_close)) * scale;
  const candleWidth = Math.max(3, Math.min(width * 0.66, 12));
  const bodyHeight = Math.max(bodyBottom - bodyTop, 2);
  return (
    <g>
      <line x1={x + width / 2} y1={y} x2={x + width / 2} y2={y + height} stroke={color} strokeWidth={1.4} />
      <rect x={x + (width - candleWidth) / 2} y={bodyTop} width={candleWidth} height={bodyHeight} rx={1}
        fill={hollow && isUp ? "#fff" : color} stroke={color} strokeWidth={1.3} />
    </g>
  );
}

function useElementWidth(ref: React.RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

export function TradingGraph({
  data,
  options,
  onResetZoom,
  onClearDrawings,
  zoomResetVersion,
  clearDrawingsVersion,
  prevClose,
}: {
  data: TradingChartPoint[];
  options: ChartOptions;
  onResetZoom: () => void;
  onClearDrawings: () => void;
  zoomResetVersion: number;
  clearDrawingsVersion: number;
  prevClose?: number;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartWidth = useElementWidth(containerRef);
  const [priceLine, setPriceLine] = useState<number | null>(null);
  const [measure, setMeasure] = useState<{ start: ComputedPoint; end: ComputedPoint } | null>(null);
  const dragStart = useRef<ComputedPoint | null>(null);
  const ignoreNextClick = useRef(false);
  const previousTimeframe = useRef(options.timeframe);
  const [zoomRange, setZoomRange] = useState({ startIndex: 0, endIndex: Math.max(data.length - 1, 0) });
  const displayData = useMemo(() => calculateSeries(data, options.style === "heikin-ashi"), [data, options.style]);
  const hasVolume = displayData.some((point) => (point.volume ?? 0) > 0);
  const firstClose = displayData[0]?.candle_open ?? 0;
  const lastClose = displayData[displayData.length - 1]?.candle_close ?? 0;
  const trendColor = lastClose >= firstClose ? "#10B981" : "#EF4444";

  useEffect(() => {
    setPriceLine(null);
    setMeasure(null);
    dragStart.current = null;
  }, [options.timeframe]);
  useEffect(() => {
    setZoomRange((current) => {
      const lastIndex = Math.max(displayData.length - 1, 0);
      if (previousTimeframe.current !== options.timeframe) {
        previousTimeframe.current = options.timeframe;
        return { startIndex: 0, endIndex: lastIndex };
      }
      return {
        startIndex: Math.min(current.startIndex, lastIndex),
        endIndex: current.endIndex === 0 || current.endIndex >= lastIndex - 2 ? lastIndex : Math.min(current.endIndex, lastIndex),
      };
    });
  }, [displayData.length, options.timeframe]);
  useEffect(() => {
    setZoomRange({ startIndex: 0, endIndex: Math.max(displayData.length - 1, 0) });
  }, [zoomResetVersion, displayData.length]);
  useEffect(() => {
    setPriceLine(null);
    setMeasure(null);
    dragStart.current = null;
  }, [clearDrawingsVersion]);

  function getPoint(state: { activePayload?: Array<{ payload?: ComputedPoint }> }) {
    return state.activePayload?.[0]?.payload;
  }
  function onChartClick(state: { activePayload?: Array<{ payload?: ComputedPoint }> }) {
    const point = getPoint(state);
    if (!point) return;
    if (options.tool === "horizontal") setPriceLine(point.candle_close);
    if (options.tool === "trendline") {
      if (ignoreNextClick.current) {
        ignoreNextClick.current = false;
        return;
      }
      if (dragStart.current?.month === point.month) return;
      if (!dragStart.current) {
        dragStart.current = point;
        setMeasure(null);
      } else {
        setMeasure({ start: dragStart.current, end: point });
        dragStart.current = null;
      }
    }
  }
  function onChartMouseDown(state: { activePayload?: Array<{ payload?: ComputedPoint }> }) {
    if (options.tool === "trendline" && !dragStart.current) dragStart.current = getPoint(state) ?? null;
  }
  function onChartMouseUp(state: { activePayload?: Array<{ payload?: ComputedPoint }> }) {
    const point = getPoint(state);
    if (options.tool === "trendline" && dragStart.current && point && dragStart.current.month !== point.month) {
      setMeasure({ start: dragStart.current, end: point });
      dragStart.current = null;
      ignoreNextClick.current = true;
    }
  }
  const clearDrawings = () => {
    setPriceLine(null);
    setMeasure(null);
    dragStart.current = null;
    ignoreNextClick.current = false;
    onClearDrawings();
  };
  const resetZoom = () => {
    setZoomRange({ startIndex: 0, endIndex: Math.max(displayData.length - 1, 0) });
    onResetZoom();
  };
  const movePct = measure && measure.start.candle_close !== 0
    ? ((measure.end.candle_close - measure.start.candle_close) / measure.start.candle_close) * 100
    : null;
  const height = "h-[270px] sm:h-[340px] xl:h-[480px]";

  return (
    <div className="min-w-0 space-y-2">
      {measure && movePct !== null && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-indigo-100 bg-indigo-50 px-3 py-2 font-mono text-xs tabular-nums text-indigo-900">
          <span>Measure: {formatINR(measure.end.candle_close - measure.start.candle_close)}</span>
          <span className={movePct >= 0 ? "text-emerald-700" : "text-rose-700"}>{movePct >= 0 ? "+" : ""}{movePct.toFixed(2)}%</span>
          <span className="text-indigo-700">{measure.start.month} → {measure.end.month}</span>
        </div>
      )}
      <div ref={containerRef} className={`w-full min-w-0 ${options.rsi ? "h-[210px] sm:h-[275px] xl:h-[375px]" : height}`} style={{ touchAction: "pan-y" }}>
        {chartWidth === 0 || !displayData.length ? (
          <div className="flex h-full items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-center text-xs text-slate-500">
            {chartWidth === 0 ? "Preparing chart…" : `No ${options.timeframe} bars available. Choose another interval.`}
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={displayData} margin={{ top: 10, right: 12, left: -8, bottom: options.rsi ? 8 : 0 }}
              onClick={onChartClick} onMouseDown={onChartMouseDown} onMouseUp={onChartMouseUp}>
              <defs>
                <linearGradient id="tradingGraphFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={trendColor} stopOpacity={0.3} />
                  <stop offset="100%" stopColor={trendColor} stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis dataKey="month" stroke="#94A3B8" fontSize={10} minTickGap={24} tickLine={false}
                tick={{ style: { fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontVariantNumeric: "tabular-nums" } }} />
              <YAxis yAxisId="price" stroke="#94A3B8" fontSize={10} width={58} domain={["auto", "auto"]}
                tickFormatter={(value: number) => `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`}
                tick={{ style: { fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontVariantNumeric: "tabular-nums" } }} />
              {options.volume && hasVolume && <YAxis yAxisId="volume" orientation="right" hide domain={[0, "dataMax * 4"]} />}
              <Tooltip cursor={options.tool === "crosshair" ? { stroke: "#64748B", strokeDasharray: "3 3" } : false}
                content={({ active, payload, label }) => {
                  const point = payload?.[0]?.payload as ComputedPoint | undefined;
                  if (!active || !point) return null;
                  return (
                    <div className="space-y-1 rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-xs text-slate-800 shadow-xl">
                      <p className="font-semibold text-slate-500">{label} IST</p>
                      <div className="grid grid-cols-2 gap-x-3 font-mono tabular-nums">
                        <span>O {formatINR(point.candle_open)}</span><span>H {formatINR(point.candle_high)}</span>
                        <span>L {formatINR(point.candle_low)}</span><span>C {formatINR(point.candle_close)}</span>
                        {point.volume ? <span className="col-span-2">V {point.volume.toLocaleString("en-IN")}</span> : null}
                        {options.vwap && ["1m", "5m", "15m", "30m", "1H"].includes(options.timeframe) && <span className="col-span-2 text-sky-700">VWAP {formatINR(point.vwap)}</span>}
                        {options.ema20 && <span className="col-span-2 text-violet-700">EMA 20 {formatINR(point.ema20)}</span>}
                        {options.ema50 && <span className="col-span-2 text-amber-700">EMA 50 {formatINR(point.ema50)}</span>}
                        {options.bollinger && <span className="col-span-2 text-slate-600">BB {formatINR(point.bb_lower)} / {formatINR(point.bb_mid)} / {formatINR(point.bb_upper)}</span>}
                        {options.rsi && <span className="col-span-2 text-fuchsia-700">RSI 14 {point.rsi14.toFixed(1)}</span>}
                      </div>
                    </div>
                  );
                }} />
              {prevClose && options.timeframe !== "1D" && options.timeframe !== "1W" && options.timeframe !== "1M" &&
                <ReferenceLine yAxisId="price" y={prevClose} stroke="#94A3B8" strokeDasharray="4 4" />}
              {priceLine !== null && <ReferenceLine yAxisId="price" y={priceLine} stroke="#F59E0B" strokeWidth={2} label={{ value: `Alert ${formatINR(priceLine)}`, fill: "#B45309", fontSize: 10 }} />}
              {measure && <ReferenceLine yAxisId="price" segment={[
                { x: measure.start.month, y: measure.start.candle_close },
                { x: measure.end.month, y: measure.end.candle_close },
              ]} stroke="#6366F1" strokeWidth={2} />}
              {options.volume && hasVolume && <Bar yAxisId="volume" dataKey="volume" name="Volume" opacity={0.28} radius={[2, 2, 0, 0]}>
                {displayData.map((point, index) => <Cell key={`${point.month}-${index}`} fill={point.candle_close >= point.candle_open ? "#10B981" : "#EF4444"} />)}
              </Bar>}
              {(options.style === "candles" || options.style === "hollow" || options.style === "heikin-ashi") &&
                <Bar yAxisId="price" dataKey="candle_range" name="OHLC" shape={<CandleShape hollow={options.style === "hollow"} />} />}
              {(options.style === "line" || options.style === "area") &&
                <Area yAxisId="price" type="monotone" dataKey="candle_close" name="Price" stroke={trendColor} strokeWidth={2}
                  fill={options.style === "area" ? "url(#tradingGraphFill)" : "transparent"} />}
              {options.vwap && ["1m", "5m", "15m", "30m", "1H"].includes(options.timeframe) &&
                <Area yAxisId="price" type="monotone" dataKey="vwap" name="VWAP" stroke="#0EA5E9" strokeWidth={1.5} dot={false} fill="none" />}
              {options.ema20 && <Area yAxisId="price" type="monotone" dataKey="ema20" name="EMA 20" stroke="#8B5CF6" strokeWidth={1.5} dot={false} fill="none" />}
              {options.ema50 && <Area yAxisId="price" type="monotone" dataKey="ema50" name="EMA 50" stroke="#F59E0B" strokeWidth={1.5} dot={false} fill="none" />}
              {options.bollinger && <>
                <Area yAxisId="price" type="monotone" dataKey="bb_mid" name="Bollinger Midline" stroke="#64748B" strokeWidth={1} dot={false} fill="none" />
                <Area yAxisId="price" type="monotone" dataKey="bb_upper" name="Bollinger Upper" stroke="#94A3B8" strokeDasharray="3 3" strokeWidth={1} dot={false} fill="none" />
                <Area yAxisId="price" type="monotone" dataKey="bb_lower" name="Bollinger Lower" stroke="#94A3B8" strokeDasharray="3 3" strokeWidth={1} dot={false} fill="none" />
              </>}
              <Brush dataKey="month" height={18} stroke="#2563EB" travellerWidth={8}
                startIndex={zoomRange.startIndex} endIndex={zoomRange.endIndex}
                onChange={(range) => {
                  if (typeof range?.startIndex === "number" && typeof range?.endIndex === "number") {
                    setZoomRange({ startIndex: range.startIndex, endIndex: range.endIndex });
                  }
                }} />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>
      {options.rsi && displayData.length > 0 && (
        <div className="h-16 w-full min-w-0 sm:h-20 xl:h-24">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={displayData} margin={{ top: 0, right: 12, left: -8, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis dataKey="month" hide />
              <YAxis yAxisId="rsi" domain={[0, 100]} ticks={[30, 50, 70]} stroke="#94A3B8" fontSize={9} width={30} />
              <ReferenceLine yAxisId="rsi" y={70} stroke="#CBD5E1" strokeDasharray="3 3" />
              <ReferenceLine yAxisId="rsi" y={30} stroke="#CBD5E1" strokeDasharray="3 3" />
              <Area yAxisId="rsi" type="monotone" dataKey="rsi14" name="RSI 14" stroke="#D946EF" strokeWidth={1.5} fill="#F5D0FE" fillOpacity={0.25} />
              <Tooltip formatter={(value) => [Number(value).toFixed(1), "RSI 14"]} labelFormatter={(label) => String(label)} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500">
        <span className="font-mono tabular-nums">{displayData.length} bars · {options.timeframe}</span>
        <span className="flex items-center gap-2">
          {options.tool === "horizontal" ? "Tap chart to set a price level" : null}
          {options.tool === "trendline" ? "Tap two points or drag to measure" : null}
          {priceLine !== null ? <button type="button" onClick={clearDrawings} className="font-semibold text-rose-600">Clear drawing</button> : null}
          {measure ? <button type="button" onClick={clearDrawings} className="font-semibold text-rose-600">Clear measure</button> : null}
          <button type="button" onClick={resetZoom} className="font-semibold text-blue-700 sm:hidden">Fit</button>
        </span>
      </div>
    </div>
  );
}
