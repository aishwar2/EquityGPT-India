"use client";

import { formatINR } from "@/lib/utils";

export function ChartOrderSheet({
  ticker,
  exchange,
  livePrice,
}: {
  ticker: string;
  exchange: string;
  livePrice: number;
}) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(15,23,42,0.08)] backdrop-blur md:hidden">
      <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-mono text-xs font-bold tabular-nums text-slate-900">
            {ticker} · {formatINR(livePrice)}
          </p>
          <p className="truncate text-[10px] text-slate-500">{exchange} · Internal market quote</p>
        </div>
        <span className="shrink-0 rounded-lg bg-slate-100 px-3 py-2 text-[10px] font-semibold text-slate-600">
          Internal order routing unavailable
        </span>
      </div>
    </div>
  );
}
