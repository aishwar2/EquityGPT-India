"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  CandlestickChart,
  CircleHelp,
  Clock3,
  Layers3,
  RefreshCw,
  Search,
  ShieldCheck,
  Wallet,
} from "lucide-react";

import { marketApi } from "@/lib/api";
import type {
  DashboardData,
  IntradayChartData,
  MarketSearchItem,
  MarketSessionsResponse,
  PortfolioAnalysis,
  PortfolioHolding,
  StockPricePoint,
  ZerodhaConnectionStatus,
} from "@/lib/types";
import { cn, formatINR, formatSignedPct } from "@/lib/utils";
import { useAppStore } from "@/store/useAppStore";

type ChartMode = "candles" | "area" | "ema" | "multi" | "depth" | "options";
type TerminalTab = "Holdings" | "Positions" | "Orders" | "Funds & Margin";
type FilterMode = "All" | "Today Gainers" | "Today Losers";
type Product = "CNC" | "MIS 5x" | "NRML";
type OrderType = "Market" | "Limit" | "SL" | "SL-M";
type Validity = "DAY" | "IOC";

interface DemoOrderTicket {
  ticker: string;
  exchange: string;
  side: "BUY" | "SELL";
  product: Product;
  orderType: OrderType;
  quantity: number;
  price: number;
  triggerPrice: number;
  validity: Validity;
  gtt: boolean;
}

interface DemoOrder extends DemoOrderTicket {
  id: string;
  status: "SIMULATED";
  filledPrice: number;
  createdAt: string;
}

interface DemoPosition {
  ticker: string;
  exchange: string;
  quantity: number;
  averagePrice: number;
  product: Product;
  lastPrice: number;
}

interface DemoFundTransaction {
  id: string;
  type: "DEPOSIT" | "WITHDRAW";
  amount: number;
  method: "UPI" | "NetBanking";
  createdAt: string;
}

interface DemoAccountState {
  availableFunds: number;
  usedMargin: number;
  orders: DemoOrder[];
  positions: DemoPosition[];
  ledger: DemoFundTransaction[];
}

const INITIAL_DEMO_FUNDS = 357866.78;
const INITIAL_DEMO_ACCOUNT: DemoAccountState = {
  availableFunds: INITIAL_DEMO_FUNDS,
  usedMargin: 0,
  orders: [],
  positions: [],
  ledger: [],
};

const mono = "font-mono tabular-nums";
const EMPTY_POINTS: StockPricePoint[] = [];
const EMPTY_HOLDINGS: PortfolioHolding[] = [];

function isEquityExchange(exchange: string): exchange is "NSE" | "BSE" {
  return exchange === "NSE" || exchange === "BSE";
}

function holdingDayPnl(holding: PortfolioHolding): number {
  if (typeof holding.day_pnl === "number") return holding.day_pnl;
  return typeof holding.prev_close === "number"
    ? (holding.cmp - holding.prev_close) * holding.quantity
    : 0;
}

function formatPrice(value: number | null | undefined): string {
  return typeof value === "number" && Number.isFinite(value) ? formatINR(value, 2) : "—";
}

function formatSignedMoney(value: number): string {
  return `${value >= 0 ? "+" : "-"}${formatINR(Math.abs(value), 2)}`;
}

function isDemoAccountState(value: unknown): value is DemoAccountState {
  return typeof value === "object" && value !== null &&
    "availableFunds" in value && typeof value.availableFunds === "number" &&
    "usedMargin" in value && typeof value.usedMargin === "number" &&
    "orders" in value && Array.isArray(value.orders) &&
    "positions" in value && Array.isArray(value.positions) &&
    "ledger" in value && Array.isArray(value.ledger);
}

function aggregateIntraday(
  data: IntradayChartData,
  timeframe: "5m" | "15m" | "1H" | "1D",
): IntradayChartData {
  const groupSize = timeframe === "15m" ? 3 : timeframe === "1H" ? 12 : 1;
  if (groupSize === 1) return data;
  const points: StockPricePoint[] = [];
  for (let index = 0; index < data.points.length; index += groupSize) {
    const group = data.points.slice(index, index + groupSize);
    if (!group.length) continue;
    const first = group[0];
    const last = group[group.length - 1];
    const open = first.open ?? first.price;
    const close = last.close ?? last.price;
    points.push({
      ...first,
      month: first.month,
      price: close,
      open,
      high: Math.max(...group.map((point) => point.high ?? point.price)),
      low: Math.min(...group.map((point) => point.low ?? point.price)),
      close,
      volume: group.reduce((sum, point) => sum + (point.volume ?? 0), 0),
    });
  }
  return { ...data, points };
}

function marginForOrder(order: DemoOrderTicket): number {
  const leverage = order.product === "MIS 5x" ? 5 : 1;
  return (order.price * order.quantity) / leverage;
}

function applyDemoOrder(
  account: DemoAccountState,
  ticket: DemoOrderTicket,
): DemoAccountState {
  const signedQuantity = ticket.side === "BUY" ? ticket.quantity : -ticket.quantity;
  const existing = account.positions.find((position) => position.ticker === ticket.ticker);
  const oldQuantity = existing?.quantity ?? 0;
  const newQuantity = oldQuantity + signedQuantity;
  const sameDirection = oldQuantity === 0 || Math.sign(oldQuantity) === Math.sign(signedQuantity);
  const averagePrice = !existing || sameDirection
    ? ((Math.abs(oldQuantity) * (existing?.averagePrice ?? 0)) +
      ticket.quantity * ticket.price) / Math.max(Math.abs(oldQuantity) + ticket.quantity, 1)
    : Math.sign(newQuantity) === Math.sign(oldQuantity)
      ? existing.averagePrice
      : ticket.price;
  const positions = account.positions.filter((position) => position.ticker !== ticket.ticker);
  if (newQuantity !== 0) {
    positions.push({
      ticker: ticket.ticker,
      exchange: ticket.exchange,
      quantity: newQuantity,
      averagePrice,
      product: ticket.product,
      lastPrice: ticket.price,
    });
  }
  const order: DemoOrder = {
    ...ticket,
    id: `DEMO-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
    status: "SIMULATED",
    filledPrice: ticket.price,
    createdAt: new Date().toISOString(),
  };
  const usedMargin = positions.reduce((sum, position) => {
    const leverage = position.product === "MIS 5x" ? 5 : 1;
    return sum + (Math.abs(position.quantity) * position.lastPrice) / leverage;
  }, 0);
  return {
    ...account,
    usedMargin,
    orders: [order, ...account.orders].slice(0, 100),
    positions,
  };
}

function Sparkline({ points, positive }: { points: StockPricePoint[]; positive: boolean }) {
  const prices = points.map((point) => point.close ?? point.price).filter(Number.isFinite);
  if (prices.length < 2) return <span className="text-xs text-slate-400">—</span>;
  const min = Math.min(...prices);
  const range = Math.max(...prices) - min || 1;
  const coords = prices.map((price, index) =>
    `${(index / (prices.length - 1)) * 100},${30 - ((price - min) / range) * 25}`,
  ).join(" ");
  return (
    <svg viewBox="0 0 100 32" className="h-8 w-20" role="img" aria-label="Recent price trend">
      <polyline
        fill="none"
        stroke={positive ? "#059669" : "#df514c"}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={coords}
      />
    </svg>
  );
}

function TerminalChart({
  data,
  mode,
  showEma,
  showVwap,
  height = 300,
}: {
  data: IntradayChartData | null;
  mode: "candles" | "area" | "ema";
  showEma: boolean;
  showVwap: boolean;
  height?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const points = data?.points ?? EMPTY_POINTS;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;

    const draw = () => {
      const width = canvas.clientWidth;
      if (!width) return;
      const ratio = window.devicePixelRatio || 1;
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, width, height);
      const pad = { top: 16, right: 68, bottom: 28, left: 10 };
      const chartWidth = width - pad.left - pad.right;
      const chartHeight = height - pad.top - pad.bottom;
      if (points.length < 2 || chartWidth <= 0 || chartHeight <= 0) {
        context.fillStyle = "#64748b";
        context.font = "12px sans-serif";
        context.fillText(data ? "Chart data is not available" : "Loading internal candle feed…", 16, 35);
        return;
      }

      const values = points.flatMap((point) => [
        point.high ?? point.price,
        point.low ?? point.price,
        point.close ?? point.price,
      ]).filter(Number.isFinite);
      const min = Math.min(...values);
      const max = Math.max(...values);
      const spread = max - min || Math.max(max * 0.002, 1);
      const y = (price: number) => pad.top + ((max - price) / spread) * chartHeight;
      const x = (index: number) => pad.left + (index / Math.max(points.length - 1, 1)) * chartWidth;

      context.font = "10px ui-monospace, monospace";
      context.textAlign = "right";
      for (let line = 0; line <= 4; line += 1) {
        const price = max - (spread * line) / 4;
        const yPos = pad.top + (chartHeight * line) / 4;
        context.strokeStyle = "#e8edf3";
        context.lineWidth = 1;
        context.beginPath();
        context.moveTo(pad.left, yPos);
        context.lineTo(width - pad.right + 4, yPos);
        context.stroke();
        context.fillStyle = "#64748b";
        context.fillText(formatINR(price, 2), width - 5, yPos + 3);
      }

      const prices = points.map((point) => point.close ?? point.price);
      if (mode === "area" || mode === "ema") {
        const gradient = context.createLinearGradient(0, pad.top, 0, pad.top + chartHeight);
        gradient.addColorStop(0, "rgba(56,126,209,0.22)");
        gradient.addColorStop(1, "rgba(56,126,209,0.01)");
        context.beginPath();
        prices.forEach((price, index) => {
          if (index === 0) context.moveTo(x(index), y(price));
          else context.lineTo(x(index), y(price));
        });
        context.lineTo(x(points.length - 1), pad.top + chartHeight);
        context.lineTo(x(0), pad.top + chartHeight);
        context.closePath();
        context.fillStyle = gradient;
        context.fill();
        context.beginPath();
        prices.forEach((price, index) => {
          if (index === 0) context.moveTo(x(index), y(price));
          else context.lineTo(x(index), y(price));
        });
        context.strokeStyle = "#387ed1";
        context.lineWidth = 2;
        context.stroke();

      } else {
        const candleWidth = Math.max(2, Math.min(9, chartWidth / points.length * 0.62));
        points.forEach((point, index) => {
          const open = point.open ?? point.price;
          const close = point.close ?? point.price;
          const high = point.high ?? Math.max(open, close);
          const low = point.low ?? Math.min(open, close);
          const rising = close >= open;
          const color = rising ? "#059669" : "#df514c";
          context.strokeStyle = color;
          context.fillStyle = color;
          context.lineWidth = 1;
          context.beginPath();
          context.moveTo(x(index), y(high));
          context.lineTo(x(index), y(low));
          context.stroke();
          const top = Math.min(y(open), y(close));
          const bodyHeight = Math.max(1, Math.abs(y(open) - y(close)));
          context.fillRect(x(index) - candleWidth / 2, top, candleWidth, bodyHeight);
        });
      }

      if (showEma || mode === "ema") {
        const alpha = 2 / (Math.min(prices.length, 20) + 1);
        let ema = prices[0];
        context.beginPath();
        prices.forEach((price, index) => {
          ema = index === 0 ? price : price * alpha + ema * (1 - alpha);
          if (index === 0) context.moveTo(x(index), y(ema));
          else context.lineTo(x(index), y(ema));
        });
        context.setLineDash([5, 4]);
        context.strokeStyle = "#f97316";
        context.lineWidth = 1.5;
        context.stroke();
        context.setLineDash([]);
      }

      if (showVwap) {
        let cumulativeVolume = 0;
        let cumulativeValue = 0;
        const vwapPoints = points.map((point) => {
          const volume = point.volume ?? 0;
          if (volume <= 0) return null;
          const typicalPrice = ((point.high ?? point.price) + (point.low ?? point.price) + (point.close ?? point.price)) / 3;
          cumulativeVolume += volume;
          cumulativeValue += typicalPrice * volume;
          return cumulativeValue / cumulativeVolume;
        });
        if (vwapPoints.some((value) => value !== null)) {
          context.beginPath();
          vwapPoints.forEach((value, index) => {
            if (typeof value !== "number" || !Number.isFinite(value)) return;
            if (index === 0 || typeof vwapPoints[index - 1] !== "number") context.moveTo(x(index), y(value));
            else context.lineTo(x(index), y(value));
          });
          context.strokeStyle = "#8b5cf6";
          context.lineWidth = 1.5;
          context.stroke();
        }
      }

      const latest = points[points.length - 1].close ?? data?.cmp;
      if (typeof latest === "number") {
        const latestY = Math.max(pad.top + 6, Math.min(pad.top + chartHeight - 6, y(latest)));
        context.fillStyle = "#387ed1";
        context.fillRect(width - pad.right + 7, latestY - 9, pad.right - 12, 18);
        context.fillStyle = "#fff";
        context.textAlign = "left";
        context.fillText(formatINR(latest, 2), width - pad.right + 10, latestY + 3);
      }

      if (hoverIndex !== null && hoverIndex < points.length) {
        const pointX = x(hoverIndex);
        context.setLineDash([3, 4]);
        context.strokeStyle = "#64748b";
        context.beginPath();
        context.moveTo(pointX, pad.top);
        context.lineTo(pointX, pad.top + chartHeight);
        context.stroke();
        context.setLineDash([]);
      }
    };

    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [data, height, hoverIndex, mode, points, showEma, showVwap]);

  const hoveredPoint = hoverIndex !== null ? points[hoverIndex] : null;
  return (
    <div className="relative">
      <canvas
        ref={canvasRef}
        style={{ height }}
        className="block w-full"
        aria-label="Interactive internal market chart"
        onMouseMove={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          const index = Math.round(((event.clientX - rect.left - 10) / Math.max(rect.width - 78, 1)) * (points.length - 1));
          setHoverIndex(Math.max(0, Math.min(points.length - 1, index)));
        }}
        onMouseLeave={() => setHoverIndex(null)}
      />
      {hoveredPoint && (
        <div className="pointer-events-none absolute left-3 top-2 rounded-lg border border-slate-200 bg-white/95 px-2.5 py-1.5 text-[10px] shadow-sm">
          <p className="font-semibold text-slate-700">{hoveredPoint.date ?? hoveredPoint.month}</p>
          <p className={mono}>O {formatPrice(hoveredPoint.open)} · H {formatPrice(hoveredPoint.high)}</p>
          <p className={mono}>L {formatPrice(hoveredPoint.low)} · C {formatPrice(hoveredPoint.close ?? hoveredPoint.price)}</p>
        </div>
      )}
    </div>
  );
}

function MiniInstrumentChart({ ticker }: { ticker: string }) {
  const [data, setData] = useState<IntradayChartData | null>(null);
  useEffect(() => {
    let active = true;
    void marketApi.searchUniverse(ticker, "ALL").then(async ({ items }) => {
      const item = items.find((result) => result.ticker.toUpperCase() === ticker.toUpperCase());
      if (item && isEquityExchange(item.exchange)) {
        const result = await marketApi.getStockIntraday(item.ticker, item.exchange, "1m");
        if (active) setData(result);
      }
    }).catch(() => undefined);
    return () => { active = false; };
  }, [ticker]);
  return <TerminalChart data={data} mode="area" showEma={false} showVwap={false} height={126} />;
}

export function InternalTradeTerminal() {
  const user = useAppStore((state) => state.user);
  const activeTicker = useAppStore((state) => state.activeTicker);
  const setActiveTicker = useAppStore((state) => state.setActiveTicker);
  const [portfolio, setPortfolio] = useState<PortfolioAnalysis | null>(null);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [sessions, setSessions] = useState<MarketSessionsResponse | null>(null);
  const [zerodhaStatus, setZerodhaStatus] = useState<ZerodhaConnectionStatus | null>(null);
  const [demoAccount, setDemoAccount] = useState<DemoAccountState>(INITIAL_DEMO_ACCOUNT);
  const [loadedAccountOwner, setLoadedAccountOwner] = useState<number | null | undefined>(undefined);
  const [basket, setBasket] = useState<DemoOrderTicket[]>([]);
  const [selectedStock, setSelectedStock] = useState<MarketSearchItem | null>(null);
  const [chartData, setChartData] = useState<IntradayChartData | null>(null);
  const [search, setSearch] = useState("");
  const [searchResults, setSearchResults] = useState<MarketSearchItem[]>([]);
  const [filter, setFilter] = useState<FilterMode>("All");
  const [tableSearch, setTableSearch] = useState("");
  const [tab, setTab] = useState<TerminalTab>("Holdings");
  const [chartMode, setChartMode] = useState<ChartMode>("candles");
  const [showEma, setShowEma] = useState(false);
  const [showVwap, setShowVwap] = useState(false);
  const [timeframe, setTimeframe] = useState<"1m" | "5m" | "15m" | "1H" | "1D">("1m");
  const [ticketSide, setTicketSide] = useState<"BUY" | "SELL" | null>(null);
  const [fundsOpen, setFundsOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [chartError, setChartError] = useState("");
  const [fundsNotice, setFundsNotice] = useState("");
  const [fundsError, setFundsError] = useState("");

  const accountStorageKey = `marketmitra-demo-trade-account:${user?.id ?? "guest"}`;

  useEffect(() => {
    let active = true;
    try {
      const raw = window.localStorage.getItem(accountStorageKey);
      const parsed: unknown = raw ? JSON.parse(raw) : null;
      if (active) {
        setDemoAccount(isDemoAccountState(parsed) ? parsed : INITIAL_DEMO_ACCOUNT);
        setLoadedAccountOwner(user?.id ?? null);
      }
    } catch (storageError) {
      if (active) {
        setDemoAccount(INITIAL_DEMO_ACCOUNT);
        setFundsError(storageError instanceof Error ? storageError.message : "Could not load demo account state.");
        setLoadedAccountOwner(user?.id ?? null);
      }
    }
    return () => { active = false; };
  }, [accountStorageKey, user?.id]);

  useEffect(() => {
    if (loadedAccountOwner !== (user?.id ?? null)) return;
    try {
      window.localStorage.setItem(accountStorageKey, JSON.stringify(demoAccount));
    } catch (storageError) {
      setFundsError(storageError instanceof Error ? storageError.message : "Could not save demo account state.");
    }
  }, [accountStorageKey, demoAccount, loadedAccountOwner, user?.id]);

  const refreshInternalData = useCallback(async (background = false) => {
    if (background) setRefreshing(true);
    else setLoading(true);
    const started = performance.now();
    const [portfolioResult, dashboardResult, sessionsResult] = await Promise.allSettled([
      marketApi.getPortfolio(),
      marketApi.getDashboard(),
      marketApi.getMarketSessions(),
    ]);
    setLatencyMs(Math.round(performance.now() - started));
    if (portfolioResult.status === "fulfilled") setPortfolio(portfolioResult.value);
    if (dashboardResult.status === "fulfilled") setDashboard(dashboardResult.value);
    if (sessionsResult.status === "fulfilled") setSessions(sessionsResult.value);
    const failures = [portfolioResult, dashboardResult, sessionsResult].filter((result) => result.status === "rejected");
    setError(failures.length === 3
      ? "Internal portfolio and market feeds are unavailable."
      : failures.length
        ? "Some internal market data could not be refreshed."
        : "");
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    void refreshInternalData();
    const timer = window.setInterval(() => void refreshInternalData(true), 30_000);
    return () => window.clearInterval(timer);
  }, [refreshInternalData]);

  useEffect(() => {
    let active = true;
    void marketApi.getZerodhaStatus()
      .then((status) => {
        if (active) setZerodhaStatus(status);
      })
      .catch(() => {
        if (active) setZerodhaStatus(null);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const query = search.trim();
    if (!query) {
      setSearchResults([]);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      void marketApi.searchUniverse(query, "ALL")
        .then(({ items }) => {
          if (active) setSearchResults(items.filter((item) => item.exchange === "NSE" || item.exchange === "BSE").slice(0, 8));
        })
        .catch((requestError: unknown) => {
          if (active) setError(requestError instanceof Error ? requestError.message : "Market search failed.");
        });
    }, 220);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [search]);

  useEffect(() => {
    if (!selectedStock || !isEquityExchange(selectedStock.exchange)) {
      setChartData(null);
      return;
    }
    const ticker = selectedStock.ticker;
    const exchange = selectedStock.exchange;
    let active = true;
    const fetchBars = async () => {
      try {
        const apiTimeframe = timeframe === "1m" ? "1m" : "1D";
        const data = await marketApi.getStockIntraday(ticker, exchange, apiTimeframe);
        if (active) {
          setChartData(timeframe === "1m" ? data : aggregateIntraday(data, timeframe));
          setChartError("");
        }
      } catch (requestError) {
        if (active) setChartError(requestError instanceof Error ? requestError.message : "Internal candle feed unavailable.");
      }
    };
    void fetchBars();
    const timer = window.setInterval(() => void fetchBars(), 15_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [selectedStock, timeframe]);

  useEffect(() => {
    if (!chartData) return;
    setDemoAccount((current) => {
      let changed = false;
      const positions = current.positions.map((position) => {
        if (position.ticker !== chartData.ticker || position.lastPrice === chartData.cmp) return position;
        changed = true;
        return { ...position, lastPrice: chartData.cmp };
      });
      if (!changed) return current;
      const usedMargin = positions.reduce((sum, position) => {
        const leverage = position.product === "MIS 5x" ? 5 : 1;
        return sum + (Math.abs(position.quantity) * position.lastPrice) / leverage;
      }, 0);
      return { ...current, positions, usedMargin };
    });
  }, [chartData]);

  useEffect(() => {
    if (selectedStock || !portfolio?.holdings.length) return;
    const ticker = portfolio.holdings.find((holding) => holding.ticker === activeTicker)?.ticker
      ?? portfolio.holdings[0].ticker;
    let active = true;
    void marketApi.searchUniverse(ticker, "ALL").then(({ items }) => {
      if (!active) return;
      const instrument = items.find((item) => item.ticker.toUpperCase() === ticker.toUpperCase());
      if (instrument) setSelectedStock(instrument);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [activeTicker, portfolio, selectedStock]);

  const holdings = portfolio?.holdings ?? EMPTY_HOLDINGS;
  const dayPnl = holdings.reduce((sum, holding) => sum + holdingDayPnl(holding), 0);
  const filteredHoldings = useMemo(() => holdings.filter((holding) => {
    const matchesText = `${holding.ticker} ${holding.name} ${holding.sector}`.toLowerCase().includes(tableSearch.toLowerCase());
    const change = holdingDayPnl(holding);
    return matchesText && (filter === "All" || (filter === "Today Gainers" ? change > 0 : change < 0));
  }), [filter, holdings, tableSearch]);
  const indices = dashboard?.indices ?? [];
  const nifty = indices.find((index) => index.name.toUpperCase() === "NIFTY 50");
  const sensex = indices.find((index) => index.name.toUpperCase() === "SENSEX");
  const currentPrice = chartData?.cmp ?? selectedStock?.cmp ?? null;

  function chooseInstrument(stock: MarketSearchItem) {
    setSelectedStock(stock);
    setActiveTicker(stock.ticker);
    setSearch("");
    setSearchResults([]);
    setChartError("");
  }

  async function selectHolding(holding: PortfolioHolding): Promise<boolean> {
    setActiveTicker(holding.ticker);
    try {
      const { items } = await marketApi.searchUniverse(holding.ticker, "ALL");
      const instrument = items.find((item) => item.ticker.toUpperCase() === holding.ticker.toUpperCase());
      if (!instrument) {
        setError(`Could not resolve ${holding.ticker} in the NSE/BSE market universe.`);
        return false;
      }
      chooseInstrument(instrument);
      return true;
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not resolve this holding in the market universe.");
      return false;
    }
  }

  const availableMargin = Math.max(0, demoAccount.availableFunds - demoAccount.usedMargin);

  function addToBasket(order: DemoOrderTicket) {
    setBasket((current) => [...current, order]);
    setFundsNotice(`${order.ticker} ${order.side} order added to the demo basket.`);
    setTicketSide(null);
  }

  function placeDemoOrder(order: DemoOrderTicket): boolean {
    const required = marginForOrder(order);
    if (required > availableMargin) {
      setFundsError(`Required margin ${formatINR(required, 2)} exceeds available margin ${formatINR(availableMargin, 2)}.`);
      return false;
    }
    if (
      order.side === "SELL" &&
      order.product === "CNC" &&
      (portfolio?.holdings.find((holding) => holding.ticker === order.ticker)?.quantity ?? 0) < order.quantity
    ) {
      setFundsError("CNC sell quantity exceeds your portfolio holding.");
      return false;
    }
    setDemoAccount((current) => applyDemoOrder(current, order));
    setFundsError("");
    setFundsNotice(`Demo ${order.side} ${order.quantity} ${order.ticker} simulated at ${formatINR(order.price, 2)}. No broker order was sent.`);
    setTicketSide(null);
    return true;
  }

  function placeBasketOrders() {
    const totalRequired = basket.reduce((sum, order) => sum + marginForOrder(order), 0);
    if (totalRequired > availableMargin) {
      setFundsError(`Basket requires ${formatINR(totalRequired, 2)} margin; available margin is ${formatINR(availableMargin, 2)}.`);
      return;
    }
    const cncSellQuantities = new Map<string, number>();
    basket.forEach((order) => {
      if (order.side === "SELL" && order.product === "CNC") {
        cncSellQuantities.set(order.ticker, (cncSellQuantities.get(order.ticker) ?? 0) + order.quantity);
      }
    });
    for (const [ticker, quantity] of cncSellQuantities) {
      const held = portfolio?.holdings.find((holding) => holding.ticker === ticker)?.quantity ?? 0;
      if (quantity > held) {
        setFundsError(`CNC sell quantity for ${ticker} exceeds your portfolio holding.`);
        return;
      }
    }
    setDemoAccount((current) => basket.reduce(applyDemoOrder, current));
    setBasket([]);
    setFundsError("");
    setFundsNotice("Basket simulated locally. No broker orders were sent.");
  }

  function transactDemoFunds(
    type: DemoFundTransaction["type"],
    amount: number,
    method: DemoFundTransaction["method"],
  ): boolean {
    if (!Number.isFinite(amount) || amount <= 0) {
      setFundsError("Enter an amount greater than zero.");
      return false;
    }
    if (type === "WITHDRAW" && amount > availableMargin) {
      setFundsError(`Only ${formatINR(availableMargin, 2)} is currently available to withdraw.`);
      return false;
    }
    setDemoAccount((current) => ({
      ...current,
      availableFunds: current.availableFunds + (type === "DEPOSIT" ? amount : -amount),
      ledger: [{
        id: `FUND-${Date.now()}`,
        type,
        amount,
        method,
        createdAt: new Date().toISOString(),
      }, ...current.ledger].slice(0, 100),
    }));
    setFundsError("");
    setFundsNotice(`${type === "DEPOSIT" ? "Deposit" : "Withdrawal"} recorded in the demo ledger only.`);
    return true;
  }

  const sessionByExchange = new Map((sessions?.markets ?? []).map((market) => [market.market, market]));

  return (
    <main className="mx-auto min-w-0 max-w-[1600px] space-y-4 pb-8">
      <header className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#fff1ec] text-[#FF5722]">
              <Activity className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold tracking-tight text-slate-950 sm:text-2xl">Live Trade Terminal</h1>
                <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-1 text-[10px] font-bold text-amber-800">DEMO · LOCAL LEDGER</span>
                <span className={cn("rounded-full border px-2 py-1 text-[10px] font-bold", zerodhaStatus?.connected ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-slate-200 bg-slate-50 text-slate-600")}>
                  Zerodha {zerodhaStatus ? zerodhaStatus.connected ? "CONNECTED" : "NOT CONNECTED" : "STATUS UNAVAILABLE"}
                </span>
              </div>
              <p className="mt-1 truncate text-xs text-slate-500">
                {user ? `${user.full_name} · ${user.email}` : "Authenticated account"} · internal feed polling
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(["NSE", "BSE", "MCX"] as const).map((exchange) => {
              const status = sessionByExchange.get(exchange)?.status;
              return (
                <span key={exchange} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-[10px] font-bold text-slate-700">
                  <span className={cn("h-1.5 w-1.5 rounded-full", status === "OPEN" ? "bg-emerald-500" : status === "PRE-OPEN" ? "bg-amber-500" : "bg-slate-400")} />
                  {exchange} <span className="font-medium text-slate-500">{status ?? "—"}</span>
                </span>
              );
            })}
            <button type="button" onClick={() => void refreshInternalData(true)} disabled={refreshing} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} /> Sync feed
            </button>
          </div>
        </div>
        <div className="relative mt-4">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && searchResults[0]) chooseInstrument(searchResults[0]);
              if (event.key === "Escape") { setSearch(""); setSearchResults([]); }
            }}
            placeholder="Search NSE / BSE stocks, company name or ticker…"
            className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-4 text-sm outline-none transition focus:border-blue-400 focus:bg-white focus:ring-2 focus:ring-blue-100"
            aria-label="Search NSE and BSE instruments"
          />
          {search && searchResults.length > 0 && (
            <div className="absolute z-20 mt-1 max-h-80 w-full overflow-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl">
              {searchResults.map((item) => (
                <button key={`${item.exchange}:${item.ticker}`} type="button" onClick={() => chooseInstrument(item)} className="flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left hover:bg-slate-50">
                  <span><span className="block text-sm font-bold text-slate-900">{item.ticker}</span><span className="text-[11px] text-slate-500">{item.name} · {item.exchange}</span></span>
                  <span className={`${mono} whitespace-nowrap text-sm font-semibold text-slate-800`}>{formatPrice(item.cmp)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </header>

      {error && <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800">{error}</p>}

      {fundsNotice && <p role="status" className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800">{fundsNotice}</p>}
      {fundsError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">{fundsError}</p>}

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <KpiCard label="Available for trade" value={formatINR(availableMargin, 2)} detail={`Demo cash ${formatINR(demoAccount.availableFunds, 2)} · local only`} icon={<Wallet className="h-4 w-4" />} action={() => setFundsOpen(true)} actionLabel="Manage Funds" />
        <KpiCard label="Used margin / exposure" value={formatINR(demoAccount.usedMargin, 2)} detail="Based on local demo positions" icon={<Layers3 className="h-4 w-4" />} />
        <KpiCard label="Today’s profit and loss" value={portfolio ? formatSignedMoney(dayPnl) : loading ? "Loading…" : "—"} detail="Aggregated from portfolio holding day PnL" icon={dayPnl >= 0 ? <ArrowUpRight className="h-4 w-4 text-emerald-600" /> : <ArrowDownRight className="h-4 w-4 text-rose-600" />} positive={dayPnl >= 0} />
        <KpiCard label="Live holdings" value={portfolio ? String(holdings.length) : loading ? "Loading…" : "—"} detail="Internal portfolio store" icon={<BarChart3 className="h-4 w-4" />} />
        <div className="rounded-xl border border-slate-200/90 bg-white p-3.5 shadow-sm">
          <div className="flex items-center justify-between"><p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Market feed</p><Activity className="h-4 w-4 text-blue-600" /></div>
          <div className="mt-2 grid grid-cols-2 gap-3">
            {[["NIFTY 50", nifty], ["SENSEX", sensex]].map(([label, index]) => {
              const data = index as DashboardData["indices"][number] | undefined;
              return <div key={label as string} className="min-w-0"><p className="truncate text-[10px] font-semibold text-slate-500">{label as string}</p><p className={`${mono} whitespace-nowrap text-sm font-bold text-slate-900`}>{data ? formatINR(data.value, 2) : "—"}</p><p className={cn("whitespace-nowrap text-[10px] font-semibold", (data?.change_pct ?? 0) >= 0 ? "text-emerald-700" : "text-rose-600")}>{data ? formatSignedPct(data.change_pct) : "—"}</p></div>;
            })}
          </div>
        </div>
      </section>

      <section className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(320px,0.85fr)]">
        <div className="min-w-0 space-y-4">
          <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Selected instrument</p>
                <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <h2 className="text-lg font-bold text-slate-950">{selectedStock?.ticker ?? "Select a stock"}</h2>
                  <span className="text-xs text-slate-500">{selectedStock ? `${selectedStock.name} · ${selectedStock.exchange}` : "Search the NSE / BSE universe above"}</span>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <div className="text-right">
                  <p className={`${mono} whitespace-nowrap text-lg font-bold text-slate-950`}>{formatPrice(currentPrice)}</p>
                  {chartData && <p className={cn("text-xs font-semibold", chartData.day_change_pct >= 0 ? "text-emerald-700" : "text-rose-600")}>{formatSignedPct(chartData.day_change_pct)}</p>}
                </div>
                <button type="button" onClick={() => setTicketSide("BUY")} disabled={!selectedStock} className="min-h-10 rounded-lg bg-[#387ed1] px-4 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-40">BUY</button>
                <button type="button" onClick={() => setTicketSide("SELL")} disabled={!selectedStock} className="min-h-10 rounded-lg bg-[#df514c] px-4 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-40">SELL</button>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3">
              <div className="flex flex-wrap gap-1.5">
                {([
                  ["candles", "Candles", CandlestickChart],
                  ["area", "Area", BarChart3],
                  ["multi", "Multi-graph", Layers3],
                  ["depth", "Depth", Layers3],
                  ["options", "Options", Activity],
                ] as const).map(([mode, label, Icon]) => (
                  <button key={mode} type="button" onClick={() => setChartMode(mode)} className={cn("inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2.5 text-[10px] font-semibold", chartMode === mode ? "bg-slate-900 text-white" : "border border-slate-200 text-slate-600 hover:bg-slate-50")}>
                    <Icon className="h-3.5 w-3.5" />{label}
                  </button>
                ))}
              </div>
              <div className="flex gap-1 rounded-lg bg-slate-100 p-0.5">
                {(["1m", "5m", "15m", "1H", "1D"] as const).map((period) => <button key={period} type="button" onClick={() => setTimeframe(period)} className={cn("rounded-md px-2.5 py-1 text-[10px] font-bold", timeframe === period ? "bg-white text-slate-900 shadow-sm" : "text-slate-500")}>{period}</button>)}
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3">
              <div className="flex flex-wrap gap-3 text-[10px] text-slate-600">
                <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={showEma} onChange={(event) => setShowEma(event.target.checked)} /> EMA</label>
                <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={showVwap} onChange={(event) => setShowVwap(event.target.checked)} /> VWAP</label>
              </div>
              {chartData && <div className="flex flex-wrap gap-x-3 gap-y-1 text-[9px] font-mono tabular-nums text-slate-500">
                <span>O {formatPrice(chartData.day_open)}</span><span>H {formatPrice(chartData.day_high)}</span><span>L {formatPrice(chartData.day_low)}</span><span>C {formatPrice(chartData.cmp)}</span>
                <span>VOL {chartData.points.reduce((sum, point) => sum + (point.volume ?? 0), 0).toLocaleString("en-IN")}</span>
              </div>}
            </div>
            {chartError && <p role="status" className="px-4 pt-2 text-[11px] text-amber-700">{chartError}</p>}
            {chartMode === "depth" ? (
              <Level2Panel price={currentPrice} />
            ) : chartMode === "options" ? (
              <OptionChainView price={currentPrice} ticker={selectedStock?.ticker ?? "—"} />
            ) : chartMode === "multi" ? (
              <div className="grid grid-cols-1 gap-2 p-3 sm:grid-cols-2">
                {holdings.slice(0, 4).map((holding) => <div key={holding.ticker} className="rounded-lg border border-slate-100 p-2"><p className="mb-1 text-[10px] font-bold text-slate-600">{holding.ticker} · {formatPrice(holding.cmp)}</p><MiniInstrumentChart ticker={holding.ticker} /></div>)}
                {!holdings.length && <UnavailablePanel title="No portfolio instruments to monitor" detail="Add portfolio holdings through the Portfolio Analyzer to populate this grid." />}
              </div>
            ) : (
              <div className="p-3">
                {selectedStock
                  ? <TerminalChart data={chartData} mode={chartMode} showEma={showEma} showVwap={showVwap} />
                  : <div className="grid h-[300px] place-items-center rounded-xl bg-slate-50 text-center"><div><CandlestickChart className="mx-auto h-8 w-8 text-slate-300" /><p className="mt-2 text-xs text-slate-500">Search for a listed stock to load its internal candle feed.</p></div></div>}
                <div className="mt-2 flex items-center justify-between text-[10px] text-slate-400"><span>Source: {chartData?.source ?? "Internal market data"}</span><span>{latencyMs !== null ? `${latencyMs} ms sync` : "Awaiting feed"}</span></div>
              </div>
            )}
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Portfolio &amp; session</h2>
                <p className="mt-0.5 text-[11px] text-slate-500">Holdings and valuation from the internal portfolio store</p>
              </div>
              <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-0.5">
                {(["Holdings", "Positions", "Orders", "Funds & Margin"] as const).map((item) => <button key={item} type="button" onClick={() => setTab(item)} className={cn("rounded-md px-2.5 py-1.5 text-[10px] font-semibold", tab === item ? "bg-white text-slate-900 shadow-sm" : "text-slate-500")}>{item}</button>)}
              </div>
            </div>
            {tab === "Funds & Margin" ? (
              <div className="space-y-4 p-4">
                <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-[10px] leading-relaxed text-amber-900">DEMO ledger only. Deposits and withdrawals do not move real funds or interact with Zerodha.</p>
                <div className="grid gap-2 sm:grid-cols-3">
                  {[["Available cash", demoAccount.availableFunds], ["Used margin", demoAccount.usedMargin], ["Available margin", availableMargin]].map(([label, amount]) => <div key={label as string} className="min-w-0 rounded-lg bg-slate-50 p-3"><p className="text-[10px] text-slate-500">{label as string}</p><p className={`${mono} mt-1 whitespace-nowrap text-sm font-bold text-slate-900`}>{formatINR(amount as number, 2)}</p></div>)}
                </div>
                <button type="button" onClick={() => setFundsOpen(true)} className="min-h-10 rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white">Manage demo funds</button>
                <div><h3 className="mb-2 text-xs font-bold text-slate-800">Transaction ledger</h3>{demoAccount.ledger.length ? <div className="divide-y divide-slate-100">{demoAccount.ledger.map((entry) => <div key={entry.id} className="flex items-center justify-between gap-3 py-2 text-[10px]"><span className="min-w-0"><span className="block font-semibold text-slate-800">{entry.type} · {entry.method}</span><span className="text-slate-500">{new Date(entry.createdAt).toLocaleString()}</span></span><strong className={`${mono} whitespace-nowrap ${entry.type === "DEPOSIT" ? "text-emerald-700" : "text-rose-600"}`}>{entry.type === "DEPOSIT" ? "+" : "-"}{formatINR(entry.amount, 2)}</strong></div>)}</div> : <p className="text-[11px] text-slate-500">No local fund transactions yet.</p>}</div>
              </div>
            ) : tab === "Orders" ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-[10px]">
                  <thead className="bg-slate-50 font-bold uppercase text-slate-500"><tr>{["Instrument", "Side", "Product / type", "Qty", "Price", "Status", "Time"].map((item) => <th key={item} className="px-3 py-2.5">{item}</th>)}</tr></thead>
                  <tbody className="divide-y divide-slate-100">{demoAccount.orders.map((order) => <tr key={order.id}><td className="px-3 py-2.5 font-bold text-slate-800">{order.ticker}</td><td className={cn("px-3 py-2.5 font-bold", order.side === "BUY" ? "text-emerald-700" : "text-rose-600")}>{order.side}</td><td className="px-3 py-2.5 text-slate-600">{order.product} · {order.orderType}</td><td className={`${mono} whitespace-nowrap px-3 py-2.5`}>{order.quantity}</td><td className={`${mono} whitespace-nowrap px-3 py-2.5`}>{formatINR(order.filledPrice, 2)}</td><td className="px-3 py-2.5"><span className="rounded bg-amber-50 px-1.5 py-1 font-bold text-amber-800">SIMULATED</span></td><td className="px-3 py-2.5 text-slate-500">{new Date(order.createdAt).toLocaleTimeString()}</td></tr>)}</tbody>
                </table>
                {!demoAccount.orders.length && <p className="p-8 text-center text-xs text-slate-500">No locally simulated orders. The broker has not received any orders.</p>}
              </div>
            ) : tab === "Positions" ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[620px] text-left text-[10px]">
                  <thead className="bg-slate-50 font-bold uppercase text-slate-500"><tr>{["Instrument", "Product", "Net qty", "Avg price", "Last price", "Demo P&L"].map((item) => <th key={item} className="px-3 py-2.5">{item}</th>)}</tr></thead>
                  <tbody className="divide-y divide-slate-100">{demoAccount.positions.map((position) => { const pnl = (position.lastPrice - position.averagePrice) * position.quantity; return <tr key={position.ticker}><td className="px-3 py-2.5 font-bold text-slate-800">{position.ticker}</td><td className="px-3 py-2.5 text-slate-600">{position.product}</td><td className={`${mono} whitespace-nowrap px-3 py-2.5`}>{position.quantity}</td><td className={`${mono} whitespace-nowrap px-3 py-2.5`}>{formatINR(position.averagePrice, 2)}</td><td className={`${mono} whitespace-nowrap px-3 py-2.5`}>{formatINR(position.lastPrice, 2)}</td><td className={cn(`${mono} whitespace-nowrap px-3 py-2.5 font-bold`, pnl >= 0 ? "text-emerald-700" : "text-rose-600")}>{formatSignedMoney(pnl)}</td></tr>; })}</tbody>
                </table>
                {!demoAccount.positions.length && <p className="p-8 text-center text-xs text-slate-500">No local demo positions. These are not broker positions.</p>}
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 p-3">
                  <div className="flex gap-1.5">
                    {(["All", "Today Gainers", "Today Losers"] as const).map((item) => <button key={item} type="button" onClick={() => setFilter(item)} className={cn("min-h-8 rounded-lg px-3 text-[10px] font-semibold", filter === item ? "bg-slate-900 text-white" : "border border-slate-200 text-slate-600 hover:bg-slate-50")}>{item} <span className="opacity-70">{item === "All" ? holdings.length : holdings.filter((holding) => item === "Today Gainers" ? holdingDayPnl(holding) > 0 : holdingDayPnl(holding) < 0).length}</span></button>)}
                  </div>
                  <input value={tableSearch} onChange={(event) => setTableSearch(event.target.value)} placeholder="Filter holdings…" className="h-8 w-full max-w-48 rounded-lg border border-slate-200 px-2.5 text-[11px] outline-none focus:border-blue-400" />
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[980px] text-left">
                    <thead className="bg-slate-50 text-[9px] font-bold uppercase tracking-wide text-slate-500"><tr>{["Stock & sector", "Qty", "Avg buy", "CMP", "Today P&L", "Total P&L", "Current value", "Trend", "Actions"].map((heading) => <th key={heading} className="px-3 py-2.5">{heading}</th>)}</tr></thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredHoldings.map((holding) => {
                        const today = holdingDayPnl(holding);
                        return <tr key={holding.ticker} className="hover:bg-slate-50/80">
                          <td className="px-3 py-3"><button type="button" onClick={() => void selectHolding(holding)} className="text-left"><span className="block text-xs font-bold text-slate-900">{holding.ticker}</span><span className="block max-w-40 truncate text-[10px] text-slate-500">{holding.sector || holding.name}</span></button></td>
                          <td className={`${mono} whitespace-nowrap px-3 py-3 text-xs text-slate-700`}>{holding.quantity}</td>
                          <td className={`${mono} whitespace-nowrap px-3 py-3 text-xs text-slate-700`}>{formatPrice(holding.buy_price)}</td>
                          <td className={`${mono} whitespace-nowrap px-3 py-3 text-xs font-bold text-slate-900`}>{formatPrice(holding.cmp)}</td>
                          <td className={cn(`${mono} whitespace-nowrap px-3 py-3 text-xs font-semibold`, today >= 0 ? "text-emerald-700" : "text-rose-600")}>{formatSignedMoney(today)}</td>
                          <td className={cn(`${mono} whitespace-nowrap px-3 py-3 text-xs font-semibold`, holding.pnl >= 0 ? "text-emerald-700" : "text-rose-600")}>{formatSignedMoney(holding.pnl)}</td>
                          <td className={`${mono} whitespace-nowrap px-3 py-3 text-xs text-slate-700`}>{formatINR(holding.current_value, 2)}</td>
                          <td className="px-3 py-2"><Sparkline points={chartData?.ticker === holding.ticker ? chartData.points : []} positive={today >= 0} /></td>
                          <td className="px-3 py-2"><div className="flex items-center gap-1"><button type="button" onClick={async () => { if (await selectHolding(holding)) setTicketSide("BUY"); }} className="rounded-md bg-blue-50 px-2 py-1.5 text-[9px] font-bold text-blue-700">BUY</button><button type="button" onClick={async () => { if (await selectHolding(holding)) setTicketSide("SELL"); }} className="rounded-md bg-rose-50 px-2 py-1.5 text-[9px] font-bold text-rose-700">SELL</button><button type="button" onClick={async () => { if (await selectHolding(holding)) setChartMode("depth"); }} className="rounded-md border border-slate-200 px-2 py-1.5 text-[9px] font-bold text-slate-600">Depth</button></div></td>
                        </tr>;
                      })}
                      {!filteredHoldings.length && <tr><td colSpan={9} className="px-4 py-10 text-center text-xs text-slate-500">{loading ? "Loading portfolio…" : holdings.length ? "No holdings match this filter." : "No holdings are available in the internal portfolio store."}</td></tr>}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>

        <aside className="min-w-0 space-y-4">
          <section className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <div><h2 className="text-sm font-bold text-slate-900">Account status</h2><p className="mt-0.5 text-[11px] text-slate-500">Internal project data sources</p></div>
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[9px] font-bold text-emerald-700">AUTHENTICATED</span>
            </div>
            <div className="mt-4 space-y-3">
              <StatusRow icon={<ShieldCheck className="h-4 w-4" />} label="User profile" value={user?.full_name ?? "—"} detail={user?.email ?? "Not available"} />
              <StatusRow icon={<Activity className="h-4 w-4" />} label="Market feed" value={dashboard ? "Connected" : "Unavailable"} detail={latencyMs !== null ? `Last request ${latencyMs} ms` : "Waiting for internal feed"} />
              <StatusRow icon={<ShieldCheck className="h-4 w-4" />} label="Zerodha account" value={zerodhaStatus ? zerodhaStatus.connected ? "Connected" : "Not connected" : "Status unavailable"} detail={zerodhaStatus?.profile?.user_name ?? (zerodhaStatus?.configured ? "Configured; awaiting authorization" : "Broker status API")} />
              <StatusRow icon={<Clock3 className="h-4 w-4" />} label="Update cadence" value="15–30 sec polling" detail="No sub-second streaming API exposed" />
            </div>
            <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[10px] leading-relaxed text-amber-900">
              Local demo funds/orders are separate from your Zerodha account. This terminal never sends broker orders or fund transfers.
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between"><div><h2 className="text-sm font-bold text-slate-900">Market watch</h2><p className="mt-0.5 text-[11px] text-slate-500">Universe search · internal quotes</p></div><CandlestickChart className="h-4 w-4 text-slate-500" /></div>
            <div className="mt-3 divide-y divide-slate-100">
              {searchResults.slice(0, 5).map((item) => <button key={`${item.exchange}:${item.ticker}`} type="button" onClick={() => chooseInstrument(item)} className="flex w-full items-center justify-between py-2 text-left"><span><span className="block text-xs font-bold text-slate-800">{item.ticker}</span><span className="text-[10px] text-slate-500">{item.exchange} · {item.sector}</span></span><span className={`${mono} whitespace-nowrap text-xs font-semibold`}>{formatPrice(item.cmp)}</span></button>)}
              {!searchResults.length && <p className="py-4 text-center text-[11px] text-slate-500">Search above to preview any listed instrument.</p>}
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between"><div><h2 className="text-sm font-bold text-slate-900">Funds &amp; margin</h2><p className="mt-0.5 text-[11px] text-slate-500">Local demo balance</p></div><Wallet className="h-4 w-4 text-slate-500" /></div>
            <div className="mt-3 rounded-xl bg-slate-50 p-3"><div className="flex justify-between gap-2 text-xs"><span className="text-slate-500">Available margin</span><strong className={`${mono} whitespace-nowrap`}>{formatINR(availableMargin, 2)}</strong></div><div className="mt-2 flex justify-between gap-2 text-xs"><span className="text-slate-500">Used margin</span><strong className={`${mono} whitespace-nowrap`}>{formatINR(demoAccount.usedMargin, 2)}</strong></div><p className="mt-3 text-[10px] leading-relaxed text-amber-800">Demo only · not connected to broker funds.</p></div>
            <button type="button" onClick={() => setFundsOpen(true)} className="mt-3 min-h-10 w-full rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50">Manage Funds</button>
          </section>
        </aside>
      </section>

      {ticketSide && selectedStock && <TradeTicket
        initialSide={ticketSide}
        stock={selectedStock}
        price={currentPrice}
        availableMargin={availableMargin}
        onClose={() => setTicketSide(null)}
        onPlace={placeDemoOrder}
        onBasket={addToBasket}
      />}
      {basket.length > 0 && <div className="fixed bottom-4 right-4 z-40 flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-xl">
        <span className="text-xs font-semibold text-slate-800">{basket.length} demo order{basket.length === 1 ? "" : "s"} · {formatINR(basket.reduce((sum, item) => sum + marginForOrder(item), 0), 2)}</span>
        <button type="button" onClick={() => setBasket([])} className="rounded-lg border border-slate-200 px-3 py-2 text-[10px] font-semibold text-slate-600">Clear</button>
        <button type="button" onClick={placeBasketOrders} className="rounded-lg bg-slate-900 px-3 py-2 text-[10px] font-bold text-white">Place demo basket</button>
      </div>}
      {fundsOpen && <FundsModal
        onClose={() => setFundsOpen(false)}
        onSubmit={transactDemoFunds}
      />}
    </main>
  );
}

function KpiCard({
  label,
  value,
  detail,
  icon,
  positive,
  action,
  actionLabel,
}: {
  label: string;
  value: string;
  detail: string;
  icon: React.ReactNode;
  positive?: boolean;
  action?: () => void;
  actionLabel?: string;
}) {
  return (
    <div className="rounded-xl border border-slate-200/90 bg-white p-3.5 shadow-sm">
      <div className="flex items-center justify-between gap-2"><p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{label}</p>{icon}</div>
      <p className={cn(`${mono} mt-2 whitespace-nowrap text-lg font-bold`, positive === undefined ? "text-slate-950" : positive ? "text-emerald-700" : "text-rose-600")}>{value}</p>
      <div className="mt-1 flex min-h-5 items-center justify-between gap-1"><p className="truncate text-[9px] text-slate-500">{detail}</p>{action && <button type="button" onClick={action} className="shrink-0 text-[9px] font-bold text-blue-700 hover:underline">{actionLabel}</button>}</div>
    </div>
  );
}

function StatusRow({ icon, label, value, detail }: { icon: React.ReactNode; label: string; value: string; detail: string }) {
  return <div className="flex items-start gap-2.5"><span className="mt-0.5 text-slate-500">{icon}</span><div className="min-w-0 flex-1"><div className="flex items-center justify-between gap-2"><p className="text-[11px] text-slate-500">{label}</p><p className="truncate text-[11px] font-semibold text-slate-800">{value}</p></div><p className="mt-0.5 truncate text-[10px] text-slate-400">{detail}</p></div></div>;
}

function UnavailablePanel({ title, detail }: { title: string; detail: string }) {
  return <div className="grid min-h-40 place-items-center p-6 text-center"><div><CircleHelp className="mx-auto h-6 w-6 text-slate-400" /><p className="mt-2 text-xs font-semibold text-slate-700">{title}</p><p className="mx-auto mt-1 max-w-lg text-[11px] leading-relaxed text-slate-500">{detail}</p></div></div>;
}

function Level2Panel({ price }: { price: number | null }) {
  if (price === null) return <UnavailablePanel title="Select an instrument to preview depth" detail="No level-2 exchange or broker feed is available in this terminal." />;
  const rows = Array.from({ length: 5 }, (_, index) => {
    const offset = index + 1;
    return {
      bid: price * (1 - offset * 0.0005),
      ask: price * (1 + offset * 0.0005),
      bidQty: 100 + Math.round((price * (offset + 2)) % 700),
      askQty: 100 + Math.round((price * (offset + 4)) % 700),
      bidOrders: 2 + (offset % 4),
      askOrders: 2 + ((offset + 1) % 4),
    };
  });
  const maxQty = Math.max(...rows.flatMap((row) => [row.bidQty, row.askQty]));
  const totalBid = rows.reduce((sum, row) => sum + row.bidQty, 0);
  const totalAsk = rows.reduce((sum, row) => sum + row.askQty, 0);
  return <div className="space-y-3 p-4">
    <p className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[10px] leading-relaxed text-amber-900">Illustrative demo depth only — generated for layout preview, not live exchange or Zerodha market depth.</p>
    <div className="grid grid-cols-2 gap-3">
      {([
        ["BID", rows.map((row) => ({ price: row.bid, quantity: row.bidQty, orders: row.bidOrders, color: "bg-emerald-500/10", text: "text-emerald-700" }))],
        ["ASK", rows.map((row) => ({ price: row.ask, quantity: row.askQty, orders: row.askOrders, color: "bg-rose-500/10", text: "text-rose-700" }))],
      ] as const).map(([label, sideRows]) => <div key={label} className="min-w-0 overflow-hidden rounded-lg border border-slate-100">
        <div className="grid grid-cols-[1fr_auto_auto] gap-2 bg-slate-50 px-2.5 py-2 text-[9px] font-bold uppercase text-slate-500"><span>{label}</span><span>Qty</span><span>Orders</span></div>
        {sideRows.map((row, index) => <div key={index} className="relative grid grid-cols-[1fr_auto_auto] gap-2 px-2.5 py-2 text-[10px]">
          <span className={cn("absolute inset-y-0 right-0", row.color)} style={{ width: `${(row.quantity / maxQty) * 55}%` }} />
          <span className={cn("relative z-10 font-mono tabular-nums", row.text)}>{formatINR(row.price, 2)}</span><span className="relative z-10 font-mono tabular-nums">{row.quantity}</span><span className="relative z-10 font-mono tabular-nums">{row.orders}</span>
        </div>)}
      </div>)}
    </div>
    <div className="flex justify-between gap-3 text-[10px] font-semibold text-slate-600"><span>Total bid volume <strong className="font-mono tabular-nums text-emerald-700">{totalBid.toLocaleString("en-IN")}</strong></span><span>Total ask volume <strong className="font-mono tabular-nums text-rose-700">{totalAsk.toLocaleString("en-IN")}</strong></span></div>
  </div>;
}

function OptionChainView({ price, ticker }: { price: number | null; ticker: string }) {
  if (price === null) return <UnavailablePanel title="Select an instrument to preview the option chain" detail="Option contracts and premiums are not available from the current market data API." />;
  const step = price < 500 ? 10 : price < 2000 ? 50 : 100;
  const atm = Math.round(price / step) * step;
  return <div className="space-y-3 p-4">
    <p className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[10px] leading-relaxed text-amber-900">Strike preview for {ticker}. Option premiums, open interest, and expiry data are not connected and are intentionally not shown as live values.</p>
    <div className="overflow-x-auto rounded-lg border border-slate-100">
      <table className="w-full min-w-[420px] text-center text-[10px]">
        <thead className="bg-slate-50 text-[9px] font-bold uppercase text-slate-500"><tr><th className="px-3 py-2">Call premium</th><th className="px-3 py-2">Strike</th><th className="px-3 py-2">Put premium</th></tr></thead>
        <tbody className="divide-y divide-slate-100">{[-2, -1, 0, 1, 2].map((offset) => <tr key={offset} className={offset === 0 ? "bg-blue-50/60" : ""}><td className="px-3 py-2.5 text-slate-400">—</td><td className={`${mono} px-3 py-2.5 font-bold text-slate-800`}>{(atm + offset * step).toLocaleString("en-IN")}</td><td className="px-3 py-2.5 text-slate-400">—</td></tr>)}</tbody>
      </table>
    </div>
  </div>;
}

function TradeTicket({
  initialSide,
  stock,
  price,
  availableMargin,
  onClose,
  onPlace,
  onBasket,
}: {
  initialSide: "BUY" | "SELL";
  stock: MarketSearchItem;
  price: number | null;
  availableMargin: number;
  onClose: () => void;
  onPlace: (order: DemoOrderTicket) => boolean;
  onBasket: (order: DemoOrderTicket) => void;
}) {
  const [side, setSide] = useState<"BUY" | "SELL">(initialSide);
  const [product, setProduct] = useState<Product>("CNC");
  const [orderType, setOrderType] = useState<OrderType>("Market");
  const [quantity, setQuantity] = useState("1");
  const [priceInput, setPriceInput] = useState(price?.toFixed(2) ?? "");
  const [triggerInput, setTriggerInput] = useState("");
  const [validity, setValidity] = useState<Validity>("DAY");
  const [gtt, setGtt] = useState(false);
  const [formError, setFormError] = useState("");
  const quantityNumber = Number(quantity);
  const orderPrice = orderType === "Market" ? (price ?? 0) : Number(priceInput);
  const margin = orderPrice > 0 && quantityNumber > 0 ? (orderPrice * quantityNumber) / (product === "MIS 5x" ? 5 : 1) : 0;
  const turnover = orderPrice * quantityNumber;
  const brokerageEstimate = Math.min(20, turnover * 0.0003);
  const taxEstimate = turnover * 0.00025 + brokerageEstimate * 0.18;

  function makeOrder(): DemoOrderTicket | null {
    if (!Number.isInteger(quantityNumber) || quantityNumber <= 0) {
      setFormError("Quantity must be a positive whole number.");
      return null;
    }
    if (!Number.isFinite(orderPrice) || orderPrice <= 0) {
      setFormError("A valid price is required. Wait for a live quote or enter a price.");
      return null;
    }
    const triggerPrice = Number(triggerInput);
    if ((orderType === "SL" || orderType === "SL-M") && (!Number.isFinite(triggerPrice) || triggerPrice <= 0)) {
      setFormError("Enter a positive trigger price for stop-loss orders.");
      return null;
    }
    if (margin > availableMargin) {
      setFormError(`Margin required ${formatINR(margin, 2)} exceeds available margin ${formatINR(availableMargin, 2)}.`);
      return null;
    }
    setFormError("");
    return {
      ticker: stock.ticker,
      exchange: stock.exchange,
      side,
      product,
      orderType,
      quantity: quantityNumber,
      price: orderPrice,
      triggerPrice: Number.isFinite(triggerPrice) ? triggerPrice : 0,
      validity,
      gtt,
    };
  }

  return <Modal title="Demo order ticket" onClose={onClose}>
    <div className="max-h-[80vh] space-y-3 overflow-y-auto pr-1">
      <div className="flex rounded-lg bg-slate-100 p-1">
        {(["BUY", "SELL"] as const).map((value) => <button key={value} type="button" onClick={() => setSide(value)} className={cn("min-h-9 flex-1 rounded-md text-xs font-bold", side === value ? value === "BUY" ? "bg-emerald-600 text-white" : "bg-rose-600 text-white" : "text-slate-600")}>{value}</button>)}
      </div>
      <div className="flex items-center justify-between rounded-lg bg-slate-50 p-3"><span><strong className="block text-xs text-slate-900">{stock.ticker} · {stock.exchange}</strong><span className="text-[10px] text-slate-500">{stock.name}</span></span><span className={`${mono} whitespace-nowrap text-xs font-bold text-slate-900`}>{formatPrice(price)}</span></div>
      <div className="grid grid-cols-2 gap-2.5">
        <label className="text-[10px] font-semibold text-slate-600">Product<select value={product} onChange={(event) => setProduct(event.target.value as Product)} className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs"><option>CNC</option><option>MIS 5x</option><option>NRML</option></select></label>
        <label className="text-[10px] font-semibold text-slate-600">Order type<select value={orderType} onChange={(event) => setOrderType(event.target.value as OrderType)} className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs"><option>Market</option><option>Limit</option><option>SL</option><option>SL-M</option></select></label>
        <label className="text-[10px] font-semibold text-slate-600">Quantity<input type="number" min="1" step="1" value={quantity} onChange={(event) => setQuantity(event.target.value)} className={`${mono} mt-1 h-10 w-full rounded-lg border border-slate-200 px-2 text-xs`} /></label>
        <label className="text-[10px] font-semibold text-slate-600">Price (₹)<input type="number" min="0.01" step="0.05" value={orderType === "Market" ? (price?.toFixed(2) ?? "") : priceInput} onChange={(event) => setPriceInput(event.target.value)} disabled={orderType === "Market"} className={`${mono} mt-1 h-10 w-full rounded-lg border border-slate-200 px-2 text-xs disabled:bg-slate-50`} /></label>
        {(orderType === "SL" || orderType === "SL-M") && <label className="text-[10px] font-semibold text-slate-600">Trigger price (₹)<input type="number" min="0.01" step="0.05" value={triggerInput} onChange={(event) => setTriggerInput(event.target.value)} className={`${mono} mt-1 h-10 w-full rounded-lg border border-slate-200 px-2 text-xs`} /></label>}
        <label className="text-[10px] font-semibold text-slate-600">Validity<select value={validity} onChange={(event) => setValidity(event.target.value as Validity)} className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs"><option>DAY</option><option>IOC</option></select></label>
      </div>
      <label className="flex items-center gap-2 text-[10px] font-medium text-slate-700"><input type="checkbox" checked={gtt} onChange={(event) => setGtt(event.target.checked)} /> GTT (demo ticket flag only)</label>
      <div className="rounded-lg border border-slate-200 p-3 text-[10px]">
        <div className="flex justify-between gap-2"><span className="text-slate-500">Margin required</span><strong className={`${mono} whitespace-nowrap`}>{formatINR(margin, 2)}</strong></div>
        <div className="mt-1 flex justify-between gap-2"><span className="text-slate-500">Available margin</span><strong className={`${mono} whitespace-nowrap`}>{formatINR(availableMargin, 2)}</strong></div>
        <div className="mt-1 flex justify-between gap-2"><span className="text-slate-500">Est. brokerage + taxes</span><strong className={`${mono} whitespace-nowrap`}>{formatINR(brokerageEstimate + taxEstimate, 2)}</strong></div>
        <p className="mt-2 text-[9px] leading-relaxed text-slate-400">Fee figure is an estimate, not a broker contract-note quote. No funds are deducted.</p>
      </div>
      {formError && <p role="alert" className="rounded-lg bg-rose-50 p-2 text-[10px] text-rose-700">{formError}</p>}
      <p className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[10px] leading-relaxed text-amber-900">DEMO ONLY. Placing records a local simulated order and position; it does not execute with Zerodha or any exchange.</p>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => { const order = makeOrder(); if (order) onBasket(order); }} className="min-h-10 rounded-lg border border-slate-300 text-[10px] font-bold text-slate-700">Add to basket</button>
        <button type="button" onClick={() => { const order = makeOrder(); if (order) onPlace(order); }} className={cn("min-h-10 rounded-lg text-[10px] font-bold text-white", side === "BUY" ? "bg-emerald-600 hover:bg-emerald-700" : "bg-rose-600 hover:bg-rose-700")}>Place demo {side}</button>
      </div>
    </div>
  </Modal>;
}

function FundsModal({
  onClose,
  onSubmit,
}: {
  onClose: () => void;
  onSubmit: (type: DemoFundTransaction["type"], amount: number, method: DemoFundTransaction["method"]) => boolean;
}) {
  const [type, setType] = useState<DemoFundTransaction["type"]>("DEPOSIT");
  const [method, setMethod] = useState<DemoFundTransaction["method"]>("UPI");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState("");
  return <Modal title="Manage demo funds" onClose={onClose}>
    <form className="space-y-4" onSubmit={(event) => {
      event.preventDefault();
      const succeeded = onSubmit(type, Number(amount), method);
      if (succeeded) onClose();
      else setError("Enter a valid amount or check available demo margin.");
    }}>
      <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-[10px] leading-relaxed text-amber-900">Local demo ledger only. This does not initiate a UPI/NetBanking payment or change your actual broker balance.</p>
      <div className="grid grid-cols-2 gap-2">{(["DEPOSIT", "WITHDRAW"] as const).map((value) => <button key={value} type="button" onClick={() => setType(value)} className={cn("min-h-10 rounded-lg border text-xs font-bold", type === value ? "border-blue-600 bg-blue-50 text-blue-700" : "border-slate-200 text-slate-600")}>{value === "DEPOSIT" ? "Deposit" : "Withdraw"}</button>)}</div>
      <label className="block text-[10px] font-semibold text-slate-600">Amount (₹)<input autoFocus type="number" min="0.01" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} className={`${mono} mt-1 h-11 w-full rounded-lg border border-slate-200 px-3 text-sm`} /></label>
      <label className="block text-[10px] font-semibold text-slate-600">Demo payment method<select value={method} onChange={(event) => setMethod(event.target.value as DemoFundTransaction["method"])} className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs"><option>UPI</option><option>NetBanking</option></select></label>
      {error && <p role="alert" className="text-[10px] text-rose-700">{error}</p>}
      <button type="submit" className="min-h-11 w-full rounded-lg bg-slate-900 text-xs font-bold text-white">Record demo {type.toLowerCase()}</button>
    </form>
  </Modal>;
}

function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/45 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl"><header className="mb-4 flex items-center justify-between"><h2 className="text-base font-bold text-slate-900">{title}</h2><button type="button" onClick={onClose} aria-label="Close dialog" className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50">×</button></header>{children}</section></div>;
}
