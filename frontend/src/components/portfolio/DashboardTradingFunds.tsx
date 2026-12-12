"use client";

import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Wallet } from "lucide-react";
import { marketApi } from "@/lib/api";
import { formatINR } from "@/lib/utils";

export function DashboardTradingFunds() {
  const [connected, setConnected] = useState<boolean | null>(null);
  const [availableFunds, setAvailableFunds] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function loadFunds() {
      try {
        const status = await marketApi.getZerodhaStatus();
        if (!active) return;
        setConnected(status.connected);
        if (status.connected) {
          const account = await marketApi.getZerodhaAccount();
          if (!active) return;
          const cash = account.margins.available?.cash;
          setAvailableFunds(typeof cash === "number" && Number.isFinite(cash) ? cash : null);
          if (cash === undefined || !Number.isFinite(cash)) {
            setError("Zerodha did not return an available cash balance.");
          }
        } else {
          setAvailableFunds(null);
        }
      } catch (requestError) {
        if (active) {
          setError(requestError instanceof Error ? requestError.message : "Could not load Zerodha funds.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadFunds();
    return () => {
      active = false;
    };
  }, []);

  return (
    <section className="flex h-full flex-col justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3 sm:p-4">
      <header className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-slate-900">Trading Funds</h2>
          <p className="text-[11px] text-slate-500">Zerodha trading account</p>
        </div>
        <Badge className={connected === true
          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
          : "border-slate-200 bg-slate-50 text-slate-600"}>
          {loading ? "CHECKING" : connected === null ? "UNAVAILABLE" : connected ? "CONNECTED" : "NOT CONNECTED"}
        </Badge>
      </header>
      <div>
        <p className="text-[10px] font-semibold uppercase tracking-wide text-blue-700">Available funds</p>
        <p className="mt-1 flex items-center gap-2 font-mono text-lg font-bold tabular-nums text-slate-900">
          <Wallet className="h-4 w-4 text-slate-500" />
          {availableFunds === null ? "—" : formatINR(availableFunds, 2)}
        </p>
      </div>
      <p className="text-[11px] text-slate-500">
        {error || (loading ? "Loading connected account funds…" : connected ? "Live Zerodha balance · INR" : "Zerodha account is not connected.")}
      </p>
    </section>
  );
}
