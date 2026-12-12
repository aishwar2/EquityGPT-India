"use client";

import { useEffect, useState, type FormEvent } from "react";
import dynamic from "next/dynamic";
import {
  ArrowDownToLine,
  ArrowDownUp,
  ArrowUpRight,
  BriefcaseBusiness,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { marketApi } from "@/lib/api";
import type {
  MarketSearchItem,
  ZerodhaAccountData,
  ZerodhaConnectionStatus,
  ZerodhaQuote,
} from "@/lib/types";
import { cn, formatINR } from "@/lib/utils";

const LiveOrderChart = dynamic(
  () => import("@/components/portfolio/LiveOrderChart").then((module) => module.LiveOrderChart),
  { ssr: false, loading: () => <div className="h-24 animate-pulse rounded-xl bg-slate-100" /> }
);

type OrderSide = "BUY" | "SELL";
type AccountTab = "Holdings" | "Positions" | "Orders";

function displayNumber(value: unknown): string {
  return typeof value === "number" && Number.isFinite(value) ? formatINR(value, 2) : "—";
}

export function ZerodhaTradingPanel() {
  const [status, setStatus] = useState<ZerodhaConnectionStatus | null>(null);
  const [account, setAccount] = useState<ZerodhaAccountData | null>(null);
  const [activeTab, setActiveTab] = useState<AccountTab>("Holdings");
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [orderSide, setOrderSide] = useState<OrderSide | null>(null);
  const [tickerQuery, setTickerQuery] = useState("");
  const [suggestions, setSuggestions] = useState<MarketSearchItem[]>([]);
  const [selectedStock, setSelectedStock] = useState<MarketSearchItem | null>(null);
  const [quote, setQuote] = useState<ZerodhaQuote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quantity, setQuantity] = useState("1");
  const [limitPrice, setLimitPrice] = useState("");
  const [reviewOrder, setReviewOrder] = useState(false);
  const [placingOrder, setPlacingOrder] = useState(false);

  async function loadAccount(showRefreshState = false) {
    if (showRefreshState) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const connection = await marketApi.getZerodhaStatus();
      setStatus(connection);
      if (connection.connected) {
        setAccount(await marketApi.getZerodhaAccount());
      } else {
        setAccount(null);
      }
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to load Zerodha account.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const connectResult = params.get("zerodha");
    if (connectResult === "connected") setNotice("Zerodha account connected.");
    if (connectResult === "error") setError("Zerodha login did not complete. Please try connecting again.");
    if (connectResult) {
      params.delete("zerodha");
      const query = params.toString();
      window.history.replaceState({}, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
    }
    const symbol = params.get("symbol");
    const side = params.get("side")?.toUpperCase();
    if (symbol) {
      setTickerQuery(symbol.trim().toUpperCase());
      if (side === "BUY" || side === "SELL") setOrderSide(side);
    }
    void loadAccount();
  }, []);

  useEffect(() => {
    const query = tickerQuery.trim();
    if (!orderSide || query.length < 1 || selectedStock?.ticker === query.toUpperCase()) {
      setSuggestions([]);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      marketApi.searchUniverse(query, "ALL")
        .then((response) => {
          if (active) {
            setSuggestions(response.items.filter((item) =>
              (item.exchange === "NSE" || item.exchange === "BSE") && item.cmp !== null
            ).slice(0, 6));
          }
        })
        .catch((requestError: unknown) => {
          if (active) setError(requestError instanceof Error ? requestError.message : "Stock search failed.");
        });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [orderSide, selectedStock, tickerQuery]);

  async function refreshQuote(stock = selectedStock) {
    if (!stock) return;
    setQuoteLoading(true);
    setError("");
    try {
      const latest = await marketApi.getZerodhaQuote(stock.exchange, stock.ticker);
      setQuote(latest);
      setLimitPrice(latest.last_price.toFixed(2));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not load a Zerodha quote.");
    } finally {
      setQuoteLoading(false);
    }
  }

  async function beginConnect() {
    setConnecting(true);
    setError("");
    try {
      const result = await marketApi.connectZerodha();
      window.location.assign(result.login_url);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not start Zerodha login.");
      setConnecting(false);
    }
  }

  async function disconnectAccount() {
    if (!window.confirm("Disconnect this Zerodha account from MarketMitra?")) return;
    setDisconnecting(true);
    setError("");
    try {
      const result = await marketApi.disconnectZerodha();
      setAccount(null);
      setStatus((current) => current ? { ...current, connected: false, profile: null } : current);
      setNotice(result.broker_session_invalidated
        ? "Zerodha session disconnected."
        : "Disconnected locally. The Zerodha session could not be revoked; it will expire with Zerodha.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not disconnect Zerodha.");
    } finally {
      setDisconnecting(false);
    }
  }

  function closeOrder() {
    setOrderSide(null);
    setTickerQuery("");
    setSuggestions([]);
    setSelectedStock(null);
    setQuote(null);
    setQuantity("1");
    setLimitPrice("");
    setReviewOrder(false);
    setError("");
  }

  function reviewOrderDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const shares = Number(quantity);
    const price = Number(limitPrice);
    if (!selectedStock || !quote) {
      setError("Select an instrument and load a live Zerodha quote first.");
      return;
    }
    if (!Number.isInteger(shares) || shares < 1 || !Number.isFinite(price) || price <= 0) {
      setError("Enter a whole-share quantity and a valid limit price.");
      return;
    }
    setError("");
    setReviewOrder(true);
  }

  async function submitLiveOrder() {
    if (!orderSide || !selectedStock || !quote) return;
    setPlacingOrder(true);
    setError("");
    try {
      const result = await marketApi.placeZerodhaOrder({
        exchange: selectedStock.exchange as "NSE" | "BSE",
        symbol: selectedStock.ticker,
        transaction_type: orderSide,
        quantity: Number(quantity),
        limit_price: Number(limitPrice),
        expected_ltp: quote.last_price,
        confirmed: true,
      });
      setNotice(`${result.message} Order ID: ${result.order_id}`);
      closeOrder();
      await loadAccount(true);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Zerodha did not accept the order.");
      setReviewOrder(false);
    } finally {
      setPlacingOrder(false);
    }
  }

  const availableCash = account?.margins.available?.cash;
  const totalEquity = account?.margins.net;
  const holdings = account?.holdings ?? [];
  const positions = account?.positions.net ?? [];
  const orders = account?.orders ?? [];
  const selectedHolding = selectedStock
    ? holdings.find((holding) =>
        holding.tradingsymbol.toUpperCase() === selectedStock.ticker.toUpperCase() &&
        holding.exchange.toUpperCase() === selectedStock.exchange.toUpperCase()
      )
    : undefined;

  function selectHolding(holding: ZerodhaAccountData["holdings"][number]) {
    const stock: MarketSearchItem = {
      ticker: holding.tradingsymbol,
      name: holding.tradingsymbol,
      exchange: holding.exchange,
      sector: "",
      cmp: holding.last_price,
      source: "zerodha",
    };
    setSelectedStock(stock);
    setTickerQuery(stock.ticker);
    setSuggestions([]);
    void refreshQuote(stock);
  }

  function setMaximumQuantity() {
    if (orderSide === "BUY") {
      const cash = Number(availableCash);
      const price = Number(limitPrice);
      if (!Number.isFinite(cash) || !Number.isFinite(price) || price <= 0) {
        setError("Load a live quote and account funds before calculating the maximum quantity.");
        return;
      }
      setQuantity(String(Math.max(0, Math.floor(cash / price))));
      setError("");
      return;
    }
    if (orderSide === "SELL") {
      if (!selectedHolding) {
        setError("No matching delivered holding is available to sell.");
        return;
      }
      setQuantity(String(Math.max(0, selectedHolding.quantity)));
      setError("");
    }
  }

  return (
    <section className="min-w-0 space-y-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
            <BriefcaseBusiness className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold text-slate-900 sm:text-base">Zerodha trading</h2>
              <Badge className={status?.connected
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border-slate-200 bg-slate-50 text-slate-600"}>
                {status?.connected ? "CONNECTED" : "NOT CONNECTED"}
              </Badge>
            </div>
            <p className="truncate text-[11px] text-slate-500">
              {status?.profile ? `${status.profile.user_name} · ${status.profile.user_id}` : "Broker account, live funds, holdings and orders"}
            </p>
          </div>
        </div>
        {status?.connected && (
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => void loadAccount(true)} disabled={refreshing} aria-label="Refresh Zerodha account" className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-50">
              <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} />
            </button>
            <button type="button" onClick={() => void disconnectAccount()} disabled={disconnecting} className="min-h-10 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50">
              {disconnecting ? "Disconnecting…" : "Disconnect"}
            </button>
          </div>
        )}
      </header>

      {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-medium text-blue-800">{notice}</p>}

      {!status?.connected ? (
        <div className="flex flex-col items-start justify-between gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 sm:flex-row sm:items-center">
          <div className="flex items-start gap-2">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
            <div>
              <p className="text-xs font-semibold text-slate-800">
                {loading ? "Checking broker connection…" : status?.configured ? "Connect your Zerodha account" : "Kite Connect setup required"}
              </p>
              <p className="mt-1 max-w-xl text-[11px] leading-relaxed text-slate-500">
                {status?.configured
                  ? "Sign in through Zerodha to view your real account and place confirmed CNC limit orders."
                  : "Set the Kite Connect API key, API secret, registered callback URL, and token encryption key on the backend to enable account access."}
              </p>
            </div>
          </div>
          <Button type="button" onClick={() => void beginConnect()} disabled={!status?.configured || connecting || loading} className="min-h-11 w-full shrink-0 sm:w-auto">
            {connecting ? "Opening Zerodha…" : "Connect Zerodha"}
            <ArrowUpRight className="h-4 w-4" />
          </Button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <div className="rounded-xl border border-blue-200 bg-gradient-to-br from-blue-50 to-white p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-blue-700">Available cash</p>
              <p className="mt-1 truncate font-mono text-lg font-extrabold tabular-nums text-slate-900">{displayNumber(availableCash)}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Net margin</p>
              <p className="mt-1 truncate font-mono text-lg font-extrabold tabular-nums text-slate-900">{displayNumber(totalEquity)}</p>
            </div>
            <div className="col-span-2 flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 sm:col-span-1">
              <p className="text-xs text-slate-600">Manage bank funds in Zerodha</p>
              <a href="https://console.zerodha.com/funds" target="_blank" rel="noopener noreferrer" aria-label="Manage funds in Zerodha Console" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50">
                <ExternalLink className="h-4 w-4" />
              </a>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={() => { setOrderSide("BUY"); setError(""); }} className="min-h-11 bg-emerald-600 hover:bg-emerald-700">
                Buy
              </Button>
              <Button type="button" variant="outline" onClick={() => { setOrderSide("SELL"); setError(""); }} className="min-h-11 border-rose-200 text-rose-700 hover:bg-rose-50">
                Sell
              </Button>
              <a href="https://console.zerodha.com/funds" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                <ArrowDownToLine className="h-4 w-4" /> Add / withdraw funds
              </a>
            </div>
            <p className="text-[10px] text-slate-500">Equity delivery · CNC · Limit orders</p>
          </div>

          <div className="border-t border-slate-100 pt-2">
            <div role="tablist" aria-label="Zerodha account data" className="no-scrollbar flex gap-1.5 overflow-x-auto">
              {(["Holdings", "Positions", "Orders"] as const).map((tab) => (
                <button key={tab} type="button" role="tab" aria-selected={activeTab === tab} onClick={() => setActiveTab(tab)} className={cn("min-h-10 shrink-0 rounded-lg px-3 text-xs font-semibold", activeTab === tab ? "bg-blue-600 text-white" : "text-slate-600 hover:bg-slate-100")}>
                  {tab} ({tab === "Holdings" ? holdings.length : tab === "Positions" ? positions.length : orders.length})
                </button>
              ))}
            </div>
            <div className="mt-2 max-h-56 overflow-auto">
              {loading ? <p className="py-5 text-center text-xs text-slate-500">Loading Zerodha account…</p> : activeTab === "Holdings" ? (
                holdings.length ? (
                  <table className="w-full min-w-[520px] text-xs">
                    <thead className="sticky top-0 bg-white text-left text-[10px] uppercase text-slate-500">
                      <tr><th className="py-2">Instrument</th><th className="py-2 text-right">Qty</th><th className="py-2 text-right">Avg.</th><th className="py-2 text-right">LTP</th><th className="py-2 text-right">P&amp;L</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {holdings.map((holding) => (
                        <tr key={`${holding.exchange}:${holding.tradingsymbol}`}>
                          <td className="py-2 font-semibold text-slate-800">{holding.tradingsymbol}<span className="ml-1 font-normal text-slate-400">{holding.exchange}</span></td>
                          <td className="py-2 text-right font-mono">{holding.quantity}</td>
                          <td className="py-2 text-right font-mono">{formatINR(holding.average_price, 2)}</td>
                          <td className="py-2 text-right font-mono">{formatINR(holding.last_price, 2)}</td>
                          <td className={cn("py-2 text-right font-mono font-semibold", holding.pnl >= 0 ? "text-emerald-700" : "text-rose-600")}>{formatINR(holding.pnl, 2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : <p className="py-5 text-center text-xs text-slate-500">No holdings returned by Zerodha.</p>
              ) : activeTab === "Orders" ? (
                orders.length ? (
                  <div className="divide-y divide-slate-100">
                    {orders.slice(0, 8).map((order) => (
                      <div key={order.order_id} className="flex items-center justify-between gap-3 py-2 text-xs">
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-slate-800">{order.transaction_type} {order.tradingsymbol} · {order.quantity}</p>
                          <p className="text-[10px] text-slate-500">#{order.order_id} · {order.order_timestamp}</p>
                        </div>
                        <span className={cn("shrink-0 rounded-md px-2 py-1 text-[10px] font-bold", order.status === "COMPLETE" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700")}>{order.status}</span>
                      </div>
                    ))}
                  </div>
                ) : <p className="py-5 text-center text-xs text-slate-500">No orders returned for today.</p>
              ) : positions.length ? (
                <div className="divide-y divide-slate-100">
                  {positions.map((position, index) => {
                    const symbol = String(position.tradingsymbol ?? `Position ${index + 1}`);
                    const netQuantity = Number(position.quantity ?? 0);
                    return (
                      <div key={`${symbol}:${index}`} className="flex items-center justify-between gap-3 py-2 text-xs">
                        <span className="truncate font-semibold text-slate-800">{symbol}</span>
                        <span className={cn("font-mono font-semibold", netQuantity >= 0 ? "text-emerald-700" : "text-rose-600")}>{netQuantity}</span>
                        <span className="font-mono text-slate-600">{displayNumber(position.pnl)}</span>
                      </div>
                    );
                  })}
                </div>
              ) : <p className="py-5 text-center text-xs text-slate-500">No open positions returned by Zerodha.</p>}
            </div>
          </div>
          <p className="text-[10px] leading-relaxed text-slate-500">
            Quotes and account values are fetched from Zerodha on refresh. Orders are real; a submitted order may remain pending or be rejected by the broker/exchange.
          </p>
        </>
      )}

      {orderSide && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-[1px] sm:items-center sm:p-4" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !placingOrder) closeOrder();
        }}>
          <div role="dialog" aria-modal="true" aria-labelledby="zerodha-order-title" className="max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl bg-white p-4 shadow-2xl sm:max-w-lg sm:rounded-2xl">
            <header className="mb-4 flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 id="zerodha-order-title" className="text-base font-bold text-slate-900">{reviewOrder ? "Review live order" : `Place ${orderSide} order`}</h3>
                  <Badge className="border-amber-200 bg-amber-50 text-amber-800">LIVE</Badge>
                </div>
                <p className="mt-1 text-xs text-slate-500">NSE/BSE equity delivery · CNC · LIMIT</p>
              </div>
              <button type="button" onClick={closeOrder} disabled={placingOrder} aria-label="Close order form" className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-50"><X className="h-5 w-5" /></button>
            </header>

            {!reviewOrder ? (
              <form onSubmit={reviewOrderDetails} className="space-y-3">
                {holdings.length > 0 && (
                  <div>
                    <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wide text-slate-500">Your Zerodha holdings</p>
                    <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
                      {holdings.map((holding) => (
                        <button key={`${holding.exchange}:${holding.tradingsymbol}`} type="button" onClick={() => selectHolding(holding)}
                          className="min-h-10 shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 text-left text-[10px] hover:border-blue-300 hover:bg-blue-50">
                          <span className="block font-bold text-slate-800">{holding.tradingsymbol}</span>
                          <span className="font-mono text-slate-500">Held {holding.quantity}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <label className="block space-y-1 text-xs font-semibold text-slate-700">
                  Search instrument
                  <input value={tickerQuery} onChange={(event) => {
                    setTickerQuery(event.target.value.toUpperCase());
                    setSelectedStock(null);
                    setQuote(null);
                    setError("");
                  }} placeholder="Search symbol or company" autoComplete="off" className="h-11 w-full rounded-xl border border-slate-200 px-3 text-base font-normal outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 sm:text-sm" />
                </label>
                {suggestions.length > 0 && !selectedStock && (
                  <div className="max-h-40 overflow-y-auto rounded-xl border border-slate-200">
                    {suggestions.map((stock) => (
                      <button key={`${stock.exchange}:${stock.ticker}`} type="button" onClick={() => {
                        setSelectedStock(stock);
                        setTickerQuery(stock.ticker);
                        setSuggestions([]);
                        void refreshQuote(stock);
                      }} className="flex min-h-11 w-full items-center justify-between gap-3 border-b border-slate-100 px-3 py-2 text-left last:border-0 hover:bg-slate-50">
                        <span className="min-w-0"><span className="block font-bold text-slate-900">{stock.ticker} · {stock.exchange}</span><span className="block truncate text-[11px] font-normal text-slate-500">{stock.name}</span></span>
                        <span className="shrink-0 font-mono text-xs">{displayNumber(stock.cmp)}</span>
                      </button>
                    ))}
                  </div>
                )}
                {selectedStock && (
                  <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-slate-900">{selectedStock.ticker} · {selectedStock.exchange}</p>
                        <p className="text-[10px] text-slate-500">{selectedStock.name}</p>
                        {selectedHolding && <p className="mt-1 inline-flex rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-800">Held: {selectedHolding.quantity} Qty</p>}
                      </div>
                      <div className="text-right"><p className="font-mono text-base font-extrabold text-slate-900">{quote ? formatINR(quote.last_price, 2) : "—"}</p><button type="button" onClick={() => void refreshQuote()} disabled={quoteLoading} className="text-[10px] font-semibold text-blue-700 disabled:opacity-50">{quoteLoading ? "Refreshing…" : "Refresh quote"}</button></div>
                    </div>
                    {quote?.timestamp && <p className="mt-2 text-[10px] text-slate-500">Kite quote snapshot · {quote.timestamp}</p>}
                    {quote && (
                      <details className="mt-2 border-t border-blue-100 pt-2">
                        <summary className="cursor-pointer text-[10px] font-bold text-blue-800">5-depth Orderbook</summary>
                        <div className="mt-2 grid grid-cols-2 gap-3">
                          {(["buy", "sell"] as const).map((side) => (
                            <div key={side}>
                              <p className="mb-1 text-[10px] font-bold uppercase text-slate-500">{side === "buy" ? "Top bids" : "Top asks"}</p>
                              {(quote.depth[side] ?? []).slice(0, 5).map((level, index) => (
                                <div key={index} className="flex justify-between gap-2 font-mono text-[10px] text-slate-700">
                                  <span>{formatINR(level.price, 2)}</span><span>{level.quantity.toLocaleString("en-IN")}</span>
                                </div>
                              ))}
                            </div>
                          ))}
                        </div>
                      </details>
                    )}
                  </div>
                )}
                {selectedStock && (
                  <LiveOrderChart
                    key={`${selectedStock.exchange}:${selectedStock.ticker}`}
                    stock={selectedStock}
                    livePrice={quote?.last_price ?? selectedStock.cmp ?? 0}
                  />
                )}
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1 text-xs font-semibold text-slate-700">
                    <span className="flex items-center justify-between">Quantity <button type="button" onClick={setMaximumQuantity} className="rounded px-1.5 py-0.5 text-[10px] font-bold text-blue-700 hover:bg-blue-50">Max</button></span>
                    <input type="number" min="1" step="1" value={quantity} onChange={(event) => setQuantity(event.target.value)} className="h-11 w-full rounded-xl border border-slate-200 px-3 font-mono text-base outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 sm:text-sm" />
                  </label>
                  <label className="space-y-1 text-xs font-semibold text-slate-700">
                    Limit price (₹)
                    <input type="number" min="0.05" step="0.05" value={limitPrice} onChange={(event) => setLimitPrice(event.target.value)} className="h-11 w-full rounded-xl border border-slate-200 px-3 font-mono text-base outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 sm:text-sm" />
                  </label>
                </div>
                {selectedStock && quote && <p className="text-xs text-slate-600">Order value: <strong className="font-mono">{formatINR(Number(quantity || 0) * Number(limitPrice || 0), 2)}</strong></p>}
                <Button type="submit" disabled={!selectedStock || !quote || quoteLoading} className="min-h-11 w-full">
                  Review {orderSide} order <ArrowDownUp className="h-4 w-4" />
                </Button>
              </form>
            ) : (
              <div className="space-y-4">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <dl className="grid grid-cols-2 gap-y-2 text-xs">
                    <dt className="text-slate-500">Instrument</dt><dd className="text-right font-bold text-slate-900">{selectedStock?.ticker} · {selectedStock?.exchange}</dd>
                    <dt className="text-slate-500">Side / Product</dt><dd className="text-right font-bold">{orderSide} · CNC</dd>
                    <dt className="text-slate-500">Quantity</dt><dd className="text-right font-mono font-bold">{quantity}</dd>
                    <dt className="text-slate-500">Limit price</dt><dd className="text-right font-mono font-bold">{formatINR(Number(limitPrice), 2)}</dd>
                    <dt className="text-slate-500">Estimated value</dt><dd className="text-right font-mono font-bold">{formatINR(Number(quantity) * Number(limitPrice), 2)}</dd>
                    <dt className="text-slate-500">Latest Kite LTP</dt><dd className="text-right font-mono font-bold">{quote ? formatINR(quote.last_price, 2) : "—"}</dd>
                  </dl>
                </div>
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">
                  This submits a real order to Zerodha. It may execute, remain pending, or be rejected. Check the symbol, side, quantity and limit price before continuing.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <Button type="button" variant="outline" disabled={placingOrder} onClick={() => setReviewOrder(false)} className="min-h-11">Edit</Button>
                  <Button type="button" disabled={placingOrder} onClick={() => void submitLiveOrder()} className={cn("min-h-11", orderSide === "BUY" ? "bg-emerald-600 hover:bg-emerald-700" : "bg-rose-600 hover:bg-rose-700")}>
                    {placingOrder ? "Submitting…" : `Place live ${orderSide}`}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
