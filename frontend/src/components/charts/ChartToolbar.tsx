"use client";

import { useState } from "react";
import { ChevronDown, Crosshair, Ruler, Trash2 } from "lucide-react";

import { cn } from "@/lib/utils";

export type ChartStyle = "candles" | "hollow" | "line" | "area" | "heikin-ashi";
export type ChartTimeframe = "1m" | "5m" | "15m" | "30m" | "1H" | "1D" | "1W" | "1M";
export type ChartTool = "crosshair" | "horizontal" | "trendline";

export interface ChartOptions {
  style: ChartStyle;
  timeframe: ChartTimeframe;
  vwap: boolean;
  ema20: boolean;
  ema50: boolean;
  bollinger: boolean;
  volume: boolean;
  rsi: boolean;
  tool: ChartTool;
  liveTick: boolean;
}

const TIMEFRAMES: ChartTimeframe[] = ["1m", "5m", "15m", "30m", "1H", "1D", "1W", "1M"];
const STYLES: Array<{ value: ChartStyle; label: string }> = [
  { value: "candles", label: "Candles" },
  { value: "hollow", label: "Hollow" },
  { value: "line", label: "Line" },
  { value: "area", label: "Area" },
  { value: "heikin-ashi", label: "Heikin-Ashi" },
];
const INDICATORS: Array<{ key: keyof Pick<ChartOptions, "vwap" | "ema20" | "ema50" | "bollinger" | "volume" | "rsi">; label: string }> = [
  { key: "vwap", label: "VWAP · intraday" },
  { key: "ema20", label: "EMA 20" },
  { key: "ema50", label: "EMA 50" },
  { key: "bollinger", label: "Bollinger 20, 2" },
  { key: "volume", label: "Volume Bars" },
  { key: "rsi", label: "RSI 14" },
];
const TOOL_OPTIONS: Array<{ value: ChartTool; label: string; icon: typeof Crosshair }> = [
  { value: "crosshair", label: "Crosshair", icon: Crosshair },
  { value: "horizontal", label: "Price line / Alert level", icon: Crosshair },
  { value: "trendline", label: "Trendline / Measure %", icon: Ruler },
];

export function ChartToolbar({
  options,
  onChange,
  onResetZoom,
  onClearDrawings,
  onLiveTickChange,
  hasLiveData,
}: {
  options: ChartOptions;
  onChange: (update: Partial<ChartOptions>) => void;
  onResetZoom: () => void;
  onClearDrawings: () => void;
  onLiveTickChange?: (enabled: boolean) => void;
  hasLiveData: boolean;
}) {
  const [mobileOptionsOpen, setMobileOptionsOpen] = useState(false);

  const toggleIndicator = (key: (typeof INDICATORS)[number]["key"]) => {
    onChange({ [key]: !options[key] });
  };
  const styles = (
    <div className="flex flex-wrap gap-1.5">
      {STYLES.map(({ value, label }) => (
        <button key={value} type="button" aria-pressed={options.style === value} onClick={() => onChange({ style: value })}
          className={cn("min-h-9 rounded-lg border px-2.5 text-xs font-semibold", options.style === value ? "border-blue-600 bg-blue-600 text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50")}>
          {label}
        </button>
      ))}
    </div>
  );
  const indicators = (
    <div className="flex flex-wrap gap-1.5">
      {INDICATORS.map(({ key, label }) => (
        <button key={key} type="button" aria-pressed={options[key]} onClick={() => toggleIndicator(key)}
          className={cn("min-h-9 rounded-lg border px-2.5 text-xs font-semibold", options[key] ? "border-sky-300 bg-sky-50 text-sky-800" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50")}>
          {label}
        </button>
      ))}
    </div>
  );
  const tools = (
    <div className="flex flex-wrap gap-1.5">
      {TOOL_OPTIONS.map(({ value, label, icon: Icon }) => (
        <button key={value} type="button" aria-pressed={options.tool === value} onClick={() => onChange({ tool: value })}
          className={cn("inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold", options.tool === value ? "border-indigo-300 bg-indigo-50 text-indigo-800" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50")}>
          <Icon className="h-3.5 w-3.5" />{label}
        </button>
      ))}
    </div>
  );

  return (
    <div className="space-y-2" style={{ touchAction: "pan-y" }}>
      <div className="flex min-w-0 items-center gap-2">
        <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1">
          {TIMEFRAMES.map((timeframe) => (
            <button key={timeframe} type="button" aria-pressed={options.timeframe === timeframe} onClick={() => onChange({ timeframe })}
              className={cn("min-h-9 min-w-10 shrink-0 rounded-lg px-2 text-xs font-mono font-bold", options.timeframe === timeframe ? "bg-blue-600 text-white" : "text-slate-600 hover:bg-slate-100")}>
              {timeframe}
            </button>
          ))}
        </div>
        <div className="flex shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 md:hidden">
          {(["candles", "line"] as const).map((style) => (
            <button key={style} type="button" aria-label={`${style} chart`} aria-pressed={options.style === style} onClick={() => onChange({ style })}
              className={cn("min-h-9 min-w-9 rounded-lg px-2 text-xs font-semibold capitalize", options.style === style ? "bg-slate-900 text-white" : "text-slate-600")}>
              {style === "candles" ? "C" : "L"}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => setMobileOptionsOpen(true)} className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 md:hidden">
          Indicators <ChevronDown className="h-3.5 w-3.5" />
        </button>
        <button type="button" onClick={onResetZoom} className="hidden min-h-10 shrink-0 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50 sm:inline-flex">
          Fit
        </button>
      </div>

      <div className="hidden space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2 md:block">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {styles}
          <div className="flex items-center gap-2">
            <button type="button" aria-pressed={options.liveTick} onClick={() => {
              const next = !options.liveTick;
              onChange({ liveTick: next });
              onLiveTickChange?.(next);
            }} disabled={!hasLiveData}
              className={cn("inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold disabled:opacity-50", options.liveTick && hasLiveData ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-slate-200 bg-white text-slate-600")}>
              <span className={cn("h-1.5 w-1.5 rounded-full", options.liveTick && hasLiveData ? "animate-pulse bg-emerald-500" : "bg-slate-400")} />
              15s Auto-refresh
            </button>
            <button type="button" onClick={onResetZoom} className="min-h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-600">Reset Zoom</button>
          </div>
        </div>
        {indicators}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {tools}
          <button type="button" onClick={onClearDrawings} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-rose-700 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" />Clear Drawings</button>
        </div>
      </div>

      {mobileOptionsOpen && (
        <div className="fixed inset-0 z-[70] flex items-end bg-slate-900/40 backdrop-blur-[1px] md:hidden" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setMobileOptionsOpen(false);
        }}>
          <div role="dialog" aria-modal="true" aria-label="Chart options" className="max-h-[85dvh] w-full space-y-4 overflow-y-auto rounded-t-2xl bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl">
            <div className="mx-auto h-1 w-10 rounded-full bg-slate-300" />
            <div className="flex items-center justify-between"><h3 className="text-sm font-bold text-slate-900">Chart options</h3><button type="button" onClick={() => setMobileOptionsOpen(false)} className="min-h-10 rounded-lg px-3 text-xs font-semibold text-slate-600">Done</button></div>
            <div><p className="mb-2 text-[10px] font-bold uppercase tracking-wide text-slate-500">Chart style</p>{styles}</div>
            <div><p className="mb-2 text-[10px] font-bold uppercase tracking-wide text-slate-500">Indicators</p>{indicators}</div>
            <div><p className="mb-2 text-[10px] font-bold uppercase tracking-wide text-slate-500">Drawing tools</p>{tools}</div>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => { onResetZoom(); setMobileOptionsOpen(false); }} className="min-h-11 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700">Reset Zoom</button>
              <button type="button" onClick={() => { onClearDrawings(); setMobileOptionsOpen(false); }} className="min-h-11 rounded-xl border border-rose-200 text-xs font-semibold text-rose-700">Clear Drawings</button>
            </div>
            <button type="button" aria-pressed={options.liveTick} onClick={() => {
              const next = !options.liveTick;
              onChange({ liveTick: next });
              onLiveTickChange?.(next);
            }} disabled={!hasLiveData} className="min-h-11 w-full rounded-xl border border-emerald-200 bg-emerald-50 text-xs font-bold text-emerald-800 disabled:opacity-50">
              {options.liveTick ? "15s Auto-refresh On" : "15s Auto-refresh Off"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
