"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  Area,
  Bar,
  BarChart,
  Brush,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { FinancialRow, PortfolioMonthlyPnL, RecommendationScore } from "@/lib/types";
import { cn, formatINR } from "@/lib/utils";

const CHART_COLORS = [
  "#0ea5e9",
  "#2563eb",
  "#38bdf8",
  "#6366f1",
  "#06b6d4",
  "#818cf8",
  "#0284c7",
];

type ChartMode = "candle" | "area" | "line" | "bar";
export type PriceTimeframe = "1m" | "1D" | "1M" | "3M" | "6M" | "1Y" | "ALL";

interface PricePoint {
  month: string;
  price: number;
  open?: number;
  high?: number;
  low?: number;
  close?: number;
  volume?: number;
  dma_50: number;
  dma_200: number;
  mid_band?: number;
}

interface CandlePoint extends PricePoint {
  candle_open: number;
  candle_high: number;
  candle_low: number;
  candle_close: number;
  candle_range: [number, number];
}

interface CandleShapeProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  payload?: CandlePoint;
}

function CandlestickBar(props: CandleShapeProps) {
  const { x = 0, y = 0, width = 8, height = 0, payload } = props;
  if (!payload) return null;
  const open = payload.candle_open;
  const close = payload.candle_close;
  const high = payload.candle_high;
  const low = payload.candle_low;
  const isUp = close >= open;
  const color = isUp ? "#10b981" : "#f43f5e";

  const span = Math.max(high - low, 0.0001);
  const scale = height / span;
  const bodyTop = y + (high - Math.max(open, close)) * scale;
  const bodyBottom = y + (high - Math.min(open, close)) * scale;
  const bodyHeight = Math.max(bodyBottom - bodyTop, 2.5);
  const candleWidth = Math.max(4, Math.min(width * 0.68, 14));
  const bodyX = x + (width - candleWidth) / 2;
  const wickX = x + width / 2;

  return (
    <g>
      <line x1={wickX} y1={y} x2={wickX} y2={y + height} stroke={color} strokeWidth={1.6} />
      <rect
        x={bodyX}
        y={bodyTop}
        width={candleWidth}
        height={bodyHeight}
        rx={1.5}
        fill={color}
        stroke={color}
        strokeWidth={1}
      />
    </g>
  );
}

export function PriceTrendChart({
  data,
  intraday1m,
  intraday1d,
  intradayLoading = false,
  activeTimeframe,
  onTimeframeChange,
  prevClose,
}: {
  data: PricePoint[];
  intraday1m?: PricePoint[];
  intraday1d?: PricePoint[];
  intradayLoading?: boolean;
  activeTimeframe?: PriceTimeframe;
  onTimeframeChange?: (tf: PriceTimeframe) => void;
  prevClose?: number;
}) {
  const [chartMode, setChartMode] = useState<ChartMode>("area");
  const [internalTimeframe, setInternalTimeframe] = useState<PriceTimeframe>(
    intraday1m && intraday1m.length > 0 ? "1m" : "1Y"
  );
  const timeframe = activeTimeframe ?? internalTimeframe;
  const setTimeframe = (tf: PriceTimeframe) => {
    setInternalTimeframe(tf);
    onTimeframeChange?.(tf);
  };

  const [showDma50, setShowDma50] = useState(true);
  const [showDma200, setShowDma200] = useState(true);
  const [showMidBand, setShowMidBand] = useState(false);
  const [showVolume, setShowVolume] = useState(true);
  const [showZoom, setShowZoom] = useState(false);

  const isIntraday = timeframe === "1m" || timeframe === "1D";

  const slicedData = useMemo<CandlePoint[]>(() => {
    let source = data || [];
    if (timeframe === "1m") {
      source = intraday1m && intraday1m.length > 0 ? intraday1m : [];
    } else if (timeframe === "1D") {
      source = intraday1d && intraday1d.length > 0 ? intraday1d : intraday1m && intraday1m.length > 0 ? intraday1m : [];
    }
    if (!source || source.length === 0) return [];
    const total = source.length;
    let take = total;
    if (timeframe === "1M") take = Math.max(4, Math.ceil(total * 0.16));
    else if (timeframe === "3M") take = Math.max(5, Math.ceil(total * 0.35));
    else if (timeframe === "6M") take = Math.max(6, Math.ceil(total * 0.6));

    return source.slice(-take).map((d) => {
      const c = d.close ?? d.price;
      const o = d.open ?? c;
      const h = d.high ?? Math.max(o, c);
      const l = d.low ?? Math.min(o, c);
      return {
        ...d,
        candle_open: o,
        candle_high: h,
        candle_low: l,
        candle_close: c,
        candle_range: [l, h],
      };
    });
  }, [data, intraday1m, intraday1d, timeframe]);

  const stats = useMemo(() => {
    if (slicedData.length === 0) {
      return { high: 0, low: 0, changePct: 0, startPrice: 0, endPrice: 0 };
    }
    const startPrice =
      isIntraday && prevClose && prevClose > 0 ? prevClose : slicedData[0].candle_open;
    const endPrice = slicedData[slicedData.length - 1].candle_close;
    const high = Math.max(...slicedData.map((d) => d.candle_high));
    const low = Math.min(...slicedData.map((d) => d.candle_low));
    const changePct = startPrice > 0 ? ((endPrice - startPrice) / startPrice) * 100 : 0;
    return { high, low, changePct, startPrice, endPrice };
  }, [slicedData, isIntraday, prevClose]);

  const hasVolume = slicedData.some((d) => (d.volume || 0) > 0);
  const strokeAccent = isIntraday
    ? stats.changePct >= 0
      ? "#10b981"
      : "#f43f5e"
    : "#0ea5e9";

  return (
    <div className="space-y-3">
      {/* TradingView-style Controls Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-secondary/35 p-2">
        {/* Chart Type */}
        <div className="flex items-center gap-1 rounded-lg border border-border bg-background/80 p-0.5">
          {(
            [
              { id: "candle", label: "Candles" },
              { id: "area", label: "Area" },
              { id: "line", label: "Line" },
              { id: "bar", label: "Bars" },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setChartMode(m.id)}
              className={cn(
                "rounded-md px-2.5 py-1 text-[11px] font-semibold transition-all",
                chartMode === m.id
                  ? "bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {m.label}
            </button>
          ))}
        </div>

        {/* Timeframe Selector (includes 1m & 1D Intraday) */}
        <div className="flex items-center gap-1 rounded-lg border border-border bg-background/80 p-0.5 overflow-x-auto no-scrollbar">
          {(["1m", "1D", "1M", "3M", "6M", "1Y", "ALL"] as const).map((tf) => (
            <button
              key={tf}
              type="button"
              onClick={() => setTimeframe(tf)}
              className={cn(
                "rounded-md px-2 py-1 text-[11px] font-mono font-bold transition-all whitespace-nowrap",
                timeframe === tf
                  ? tf === "1m" || tf === "1D"
                    ? "bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950"
                    : "bg-blue-600 text-white dark:bg-blue-500"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {tf}
            </button>
          ))}
        </div>

        {/* Indicator Toggles */}
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { label: isIntraday ? "VWAP" : "50-DMA", active: showDma50, toggle: () => setShowDma50((v) => !v) },
            ...(isIntraday
              ? []
              : [
                  { label: "200-DMA", active: showDma200, toggle: () => setShowDma200((v) => !v) },
                  { label: "Mid Band", active: showMidBand, toggle: () => setShowMidBand((v) => !v) },
                ]),
            ...(hasVolume
              ? [{ label: "Volume", active: showVolume, toggle: () => setShowVolume((v) => !v) }]
              : []),
            { label: "Zoom", active: showZoom, toggle: () => setShowZoom((v) => !v) },
          ].map((ind) => (
            <button
              key={ind.label}
              type="button"
              onClick={ind.toggle}
              className={cn(
                "rounded-lg border px-2 py-1 text-[11px] font-semibold transition-all",
                ind.active
                  ? "border-sky-500/45 bg-sky-500/15 text-sky-700 dark:text-sky-300"
                  : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
              )}
            >
              {ind.label}
            </button>
          ))}
        </div>
      </div>

      {/* Period Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs px-1">
        <div className="flex flex-wrap items-center gap-3 font-mono">
          <span className="text-muted-foreground">
            {isIntraday ? "Session High:" : "Range High:"}{" "}
            <strong className="text-foreground">{formatINR(stats.high)}</strong>
          </span>
          <span className="text-muted-foreground">
            Low: <strong className="text-foreground">{formatINR(stats.low)}</strong>
          </span>
          {isIntraday && prevClose && prevClose > 0 ? (
            <span className="text-muted-foreground">
              Prev Close: <strong className="text-foreground">{formatINR(prevClose)}</strong>
            </span>
          ) : null}
        </div>
        <span
          className={cn(
            "font-mono font-bold",
            stats.changePct >= 0
              ? "text-emerald-600 dark:text-emerald-400"
              : "text-rose-600 dark:text-rose-400"
          )}
        >
          {timeframe === "1m" ? "1-Min Live" : timeframe === "1D" ? "1-Day Intraday" : timeframe} Move:{" "}
          {stats.changePct >= 0 ? "+" : ""}
          {stats.changePct.toFixed(2)}%
        </span>
      </div>

      {/* Main Chart */}
      <div className="h-[270px] sm:h-[330px] w-full">
        {intradayLoading && isIntraday && slicedData.length === 0 ? (
          <div className="h-full rounded-xl border border-border bg-secondary/25 flex items-center justify-center text-xs text-muted-foreground animate-pulse">
            Loading live {timeframe} intraday feed...
          </div>
        ) : slicedData.length === 0 ? (
          <div className="h-full rounded-xl border border-border bg-secondary/25 flex items-center justify-center text-xs text-muted-foreground">
            Intraday {timeframe} bars unavailable right now — switch to 1M/1Y or click Live Refresh.
          </div>
        ) : (
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={slicedData} margin={{ top: 10, right: 10, left: -8, bottom: 0 }}>
            <defs>
              <linearGradient id="priceFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={strokeAccent} stopOpacity={0.36} />
                <stop offset="95%" stopColor={strokeAccent} stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
            <XAxis dataKey="month" stroke="#94a3b8" fontSize={11} minTickGap={16} />
            <YAxis
              yAxisId="price"
              stroke="#94a3b8"
              fontSize={11}
              domain={["auto", "auto"]}
              tickFormatter={(v) => `₹${v}`}
            />
            {showVolume && hasVolume && (
              <YAxis yAxisId="vol" orientation="right" hide domain={[0, "dataMax * 4"]} />
            )}
            <Tooltip
              content={({ active, payload, label }) => {
                if (!active || !payload || payload.length === 0) return null;
                const pt = payload[0]?.payload as CandlePoint | undefined;
                if (!pt) return null;
                return (
                  <div className="rounded-xl border border-slate-700 bg-slate-950/95 px-3.5 py-2.5 text-xs text-slate-100 shadow-xl space-y-1">
                    <p className="font-bold text-sky-400">
                      {isIntraday ? `${label} IST` : label}
                    </p>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 font-mono text-[11px]">
                      <span>O: {formatINR(pt.candle_open)}</span>
                      <span>H: {formatINR(pt.candle_high)}</span>
                      <span>L: {formatINR(pt.candle_low)}</span>
                      <span>C: {formatINR(pt.candle_close)}</span>
                    </div>
                    {showDma50 && (
                      <p className="font-mono text-[11px] text-blue-400">
                        {isIntraday ? "VWAP" : "50-DMA"}: {formatINR(pt.dma_50)}
                      </p>
                    )}
                    {!isIntraday && showDma200 && (
                      <p className="font-mono text-[11px] text-amber-400">
                        200-DMA: {formatINR(pt.dma_200)}
                      </p>
                    )}
                    {showVolume && pt.volume ? (
                      <p className="font-mono text-[11px] text-slate-300">
                        Vol: {pt.volume.toLocaleString("en-IN")}
                      </p>
                    ) : null}
                  </div>
                );
              }}
            />
            <Legend />

            {isIntraday && prevClose && prevClose > 0 && (
              <ReferenceLine
                yAxisId="price"
                y={prevClose}
                stroke="#64748b"
                strokeDasharray="4 4"
                label={{ value: "Prev Close", position: "insideTopLeft", fill: "#94a3b8", fontSize: 10 }}
              />
            )}

            {showVolume && hasVolume && (
              <Bar yAxisId="vol" dataKey="volume" name="Volume" opacity={0.32} radius={[3, 3, 0, 0]}>
                {slicedData.map((entry, idx) => (
                  <Cell
                    key={`${entry.month}-${idx}`}
                    fill={entry.candle_close >= entry.candle_open ? "#10b981" : "#f43f5e"}
                  />
                ))}
              </Bar>
            )}

            {chartMode === "candle" && (
              <Bar
                yAxisId="price"
                dataKey="candle_range"
                name="OHLC Candles"
                shape={<CandlestickBar />}
              />
            )}
            {chartMode === "area" && (
              <Area
                yAxisId="price"
                type="monotone"
                dataKey="price"
                name="Price (CMP)"
                stroke={strokeAccent}
                strokeWidth={2.5}
                fill="url(#priceFill)"
              />
            )}
            {chartMode === "line" && (
              <Line
                yAxisId="price"
                type="monotone"
                dataKey="price"
                name="Price (CMP)"
                stroke={strokeAccent}
                strokeWidth={2.5}
                dot={false}
              />
            )}
            {chartMode === "bar" && (
              <Bar yAxisId="price" dataKey="price" name="Close Price" radius={[4, 4, 0, 0]}>
                {slicedData.map((entry, idx) => (
                  <Cell
                    key={`${entry.month}-bar-${idx}`}
                    fill={entry.candle_close >= entry.candle_open ? "#10b981" : "#f43f5e"}
                  />
                ))}
              </Bar>
            )}

            {showDma50 && (
              <Line
                yAxisId="price"
                type="monotone"
                dataKey="dma_50"
                name={isIntraday ? "VWAP" : "50-DMA"}
                stroke="#3b82f6"
                strokeWidth={1.8}
                dot={false}
                strokeDasharray="4 4"
              />
            )}
            {!isIntraday && showDma200 && (
              <Line
                yAxisId="price"
                type="monotone"
                dataKey="dma_200"
                name="200-DMA"
                stroke="#f59e0b"
                strokeWidth={1.8}
                dot={false}
              />
            )}
            {!isIntraday && showMidBand && (
              <Line
                yAxisId="price"
                type="monotone"
                dataKey="mid_band"
                name="52W Mid Band"
                stroke="#8b5cf6"
                strokeWidth={1.5}
                dot={false}
                strokeDasharray="2 3"
              />
            )}
            {showZoom && slicedData.length > 4 && (
              <Brush dataKey="month" height={24} stroke="#0ea5e9" travellerWidth={8} />
            )}
          </ComposedChart>
        </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}

export function MonthlyPnLChart({
  data,
  height = 270,
}: {
  data: PortfolioMonthlyPnL[];
  height?: number;
}) {
  return (
    <div className="w-full" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" />
          <XAxis dataKey="month" stroke="#94a3b8" fontSize={11} />
          <YAxis stroke="#94a3b8" fontSize={11} tickFormatter={(v) => `₹${Math.round(v / 1000)}k`} />
          <ReferenceLine y={0} stroke="#64748b" strokeDasharray="3 3" />
          <Tooltip
            contentStyle={{
              backgroundColor: "rgba(15, 23, 42, 0.94)",
              borderColor: "rgba(148, 163, 184, 0.25)",
              borderRadius: "12px",
              color: "#f8fafc",
              fontSize: "12px",
            }}
            formatter={(val: number, name: string) => [formatINR(val), name]}
          />
          <Legend />
          <Bar dataKey="net_pnl" name="Monthly Net P&L" radius={[6, 6, 0, 0]}>
            {data.map((entry) => (
              <Cell key={entry.month} fill={entry.net_pnl >= 0 ? "#10b981" : "#f43f5e"} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SectorPerformanceChart({
  data,
}: {
  data: Array<{ sector: string; avg_change_pct: number; stock_count: number }>;
}) {
  const [viewMode, setViewMode] = useState<"bars" | "graph">("bars");
  const sorted = useMemo(
    () =>
      [...data]
        .sort((a, b) => b.avg_change_pct - a.avg_change_pct)
        .map((s) => ({
          ...s,
          shortSector: s.sector.split("&")[0].trim(),
        })),
    [data]
  );

  const advancing = sorted.filter((s) => s.avg_change_pct >= 0).length;
  const declining = sorted.length - advancing;
  const maxMove = Math.max(...sorted.map((s) => Math.abs(s.avg_change_pct)), 0.5);
  const topSector = sorted[0];
  const laggingSector = sorted[sorted.length - 1];

  return (
    <div className="space-y-3">
      {/* At-a-glance Summary & Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 font-mono font-semibold text-emerald-700 dark:text-emerald-400">
            {advancing} Up
          </span>
          <span className="rounded-md bg-rose-500/15 px-2 py-0.5 font-mono font-semibold text-rose-700 dark:text-rose-400">
            {declining} Down
          </span>
          {topSector && (
            <span className="text-muted-foreground truncate max-w-[175px]">
              Leader:{" "}
              <strong className="text-foreground">{topSector.shortSector}</strong>{" "}
              <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                {topSector.avg_change_pct >= 0 ? "+" : ""}
                {topSector.avg_change_pct.toFixed(2)}%
              </span>
            </span>
          )}
        </div>

        <div className="flex items-center rounded-lg border border-border bg-secondary/50 p-0.5">
          <button
            type="button"
            onClick={() => setViewMode("bars")}
            className={cn(
              "rounded-md px-2 py-0.5 text-[10px] font-semibold transition-colors",
              viewMode === "bars"
                ? "bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            Easy View
          </button>
          <button
            type="button"
            onClick={() => setViewMode("graph")}
            className={cn(
              "rounded-md px-2 py-0.5 text-[10px] font-semibold transition-colors",
              viewMode === "graph"
                ? "bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            Graph
          </button>
        </div>
      </div>

      {viewMode === "bars" ? (
        <div className="space-y-2 max-h-[265px] overflow-y-auto pr-0.5">
          {sorted.map((item) => {
            const pos = item.avg_change_pct >= 0;
            const widthPct = Math.max(8, Math.min(100, Math.round((Math.abs(item.avg_change_pct) / maxMove) * 100)));
            return (
              <Link
                key={item.sector}
                href={`/scanner?sector=${encodeURIComponent(item.sector)}`}
                className="block rounded-xl border border-border/70 bg-background/55 px-3 py-2 hover:border-sky-500/45 transition-colors"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0 flex items-center gap-2">
                    <span className="font-semibold text-foreground truncate">{item.sector}</span>
                    <span className="shrink-0 text-[10px] font-mono text-muted-foreground">
                      ({item.stock_count})
                    </span>
                  </div>
                  <span
                    className={cn(
                      "shrink-0 font-mono font-bold",
                      pos ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                    )}
                  >
                    {pos ? "+" : ""}
                    {item.avg_change_pct.toFixed(2)}%
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 w-full rounded-full bg-secondary overflow-hidden">
                  <div
                    className={cn("h-full rounded-full transition-all", pos ? "bg-sky-500" : "bg-rose-500")}
                    style={{ width: `${widthPct}%` }}
                  />
                </div>
              </Link>
            );
          })}
          {laggingSector && laggingSector.avg_change_pct < 0 && (
            <p className="text-[11px] text-muted-foreground px-1">
              Weakest: <strong className="text-foreground">{laggingSector.sector}</strong> (
              <span className="font-mono text-rose-600 dark:text-rose-400">
                {laggingSector.avg_change_pct.toFixed(2)}%
              </span>
              ) · Tap any sector to scan stocks
            </p>
          )}
        </div>
      ) : (
        <div className="h-[245px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={sorted} layout="vertical" margin={{ top: 4, right: 16, left: 2, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" horizontal={false} />
              <XAxis
                type="number"
                stroke="#94a3b8"
                fontSize={11}
                tickFormatter={(v) => `${v > 0 ? "+" : ""}${v}%`}
              />
              <YAxis
                type="category"
                dataKey="shortSector"
                stroke="#94a3b8"
                fontSize={11}
                width={96}
              />
              <ReferenceLine x={0} stroke="#64748b" strokeDasharray="3 3" />
              <Tooltip
                contentStyle={{
                  backgroundColor: "rgba(15, 23, 42, 0.94)",
                  borderColor: "rgba(148, 163, 184, 0.25)",
                  borderRadius: "12px",
                  color: "#f8fafc",
                  fontSize: "12px",
                }}
                formatter={(val: number) => [`${val >= 0 ? "+" : ""}${val.toFixed(2)}%`, "Sector Avg 1D"]}
              />
              <Bar dataKey="avg_change_pct" name="Avg 1D %" radius={[0, 6, 6, 0]}>
                {sorted.map((entry) => (
                  <Cell key={entry.sector} fill={entry.avg_change_pct >= 0 ? "#0ea5e9" : "#f43f5e"} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}


export function FinancialsBarChart({ data }: { data: FinancialRow[] }) {
  return (
    <div className="h-[230px] sm:h-[260px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 8, left: -10, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
          <XAxis dataKey="fiscal_year" stroke="#94a3b8" fontSize={12} />
          <YAxis stroke="#94a3b8" fontSize={12} />
          <Tooltip
            contentStyle={{
              backgroundColor: "rgba(15, 23, 42, 0.94)",
              borderColor: "rgba(148, 163, 184, 0.25)",
              borderRadius: "12px",
              color: "#f8fafc",
              fontSize: "12px",
            }}
            formatter={(val: number, name: string) => [`₹${val.toLocaleString("en-IN")} Cr`, name]}
          />
          <Legend />
          <Bar dataKey="revenue_cr" name="Revenue (₹ Cr)" fill="#3b82f6" radius={[6, 6, 0, 0]} />
          <Bar dataKey="ebitda_cr" name="EBITDA (₹ Cr)" fill="#8b5cf6" radius={[6, 6, 0, 0]} />
          <Bar dataKey="net_profit_cr" name="Net Profit (₹ Cr)" fill="#0ea5e9" radius={[6, 6, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function FactorRadarChart({ score }: { score: RecommendationScore }) {
  const radarData = [
    { factor: "Fundamental", value: score.fundamental_score },
    { factor: "Growth", value: score.growth_score },
    { factor: "Technical", value: score.technical_score },
    { factor: "Safety", value: Math.max(0, 100 - score.risk_score) },
  ];
  return (
    <div className="h-[240px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <RadarChart data={radarData}>
          <PolarGrid stroke="rgba(148,163,184,0.22)" />
          <PolarAngleAxis dataKey="factor" tick={{ fill: "#94a3b8", fontSize: 12 }} />
          <Radar
            name="AI Factor Score"
            dataKey="value"
            stroke="#0ea5e9"
            fill="#0ea5e9"
            fillOpacity={0.32}
          />
        </RadarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SectorAllocationChart({
  data,
}: {
  data: Array<{ sector: string; weight_pct: number; value: number }>;
}) {
  return (
    <div className="h-[270px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={data}
            dataKey="weight_pct"
            nameKey="sector"
            cx="50%"
            cy="50%"
            innerRadius={58}
            outerRadius={92}
            paddingAngle={3}
          >
            {data.map((entry, idx) => (
              <Cell key={entry.sector} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
            ))}
          </Pie>
          <Tooltip
            contentStyle={{
              backgroundColor: "rgba(15, 23, 42, 0.94)",
              borderColor: "rgba(148, 163, 184, 0.25)",
              borderRadius: "12px",
              color: "#f8fafc",
              fontSize: "12px",
            }}
            formatter={(val: number) => [`${val.toFixed(1)}%`, "Allocation"]}
          />
          <Legend />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}
