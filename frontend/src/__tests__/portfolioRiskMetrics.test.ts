import {
  calculateHoldingPerformance,
  calculateHoldingPricePerformance,
  calculatePortfolioRiskMetrics,
  type HoldingPerformanceRange,
} from "@/lib/portfolioRiskMetrics";
import type { PortfolioHolding } from "@/lib/types";
import type { PortfolioHistorySnapshot } from "@/store/useAppStore";

function snapshot(
  date: string,
  currentValue: number,
  investedAmount = 100,
  userId = 7,
  price = 100
): PortfolioHistorySnapshot {
  return {
    date,
    currentValue,
    investedAmount,
    userId,
    holdings: [{ ticker: "TCS", cmp: price, currentValue, quantity: 1 }],
  };
}

const currentHolding: PortfolioHolding = {
  ticker: "TCS",
  name: "Tata Consultancy Services",
  sector: "IT",
  quantity: 1,
  buy_price: 90,
  cmp: 110,
  prev_close: 108,
  market_cap_category: "Large Cap",
  beta: 1,
  invested_value: 90,
  current_value: 110,
  pnl: 20,
  pnl_pct: 22.22,
  day_pnl: 2,
  day_pnl_pct: 1.85,
  weight_pct: 100,
  risk_score: 30,
  ai_rating: "Buy",
  ai_score: 80,
};

describe("calculatePortfolioRiskMetrics", () => {
  it("calculates drawdown from observed values and ignores other users", () => {
    const result = calculatePortfolioRiskMetrics(
      [
        snapshot("2026-01-05", 100),
        snapshot("2026-01-06", 110),
        snapshot("2026-01-07", 99),
        snapshot("2026-01-08", 500, 100, 8),
      ],
      7
    );

    expect(result.maxDrawdownPct).toBeCloseTo(10, 5);
    expect(result.observationCount).toBe(2);
    expect(result.sharpeRatio).toBeNull();
    expect(result.historicalAnnualReturnRange).toBeNull();
  });

  it("adjusts invested-basis changes as cash flows", () => {
    const result = calculatePortfolioRiskMetrics(
      [
        snapshot("2026-01-05", 100, 100),
        snapshot("2026-01-06", 200, 200),
      ],
      7
    );

    expect(result.maxDrawdownPct).toBeCloseTo(0, 5);
  });

  it("keeps stale gaps from creating artificial daily returns", () => {
    const result = calculatePortfolioRiskMetrics(
      [snapshot("2026-01-05", 100), snapshot("2026-01-12", 150)],
      7
    );

    expect(result.observationCount).toBe(0);
    expect(result.maxDrawdownPct).toBeNull();
  });

  it("unlocks Sharpe and historical annual range after enough real snapshots", () => {
    const history: PortfolioHistorySnapshot[] = [];
    const date = new Date("2025-01-01T00:00:00Z");
    let value = 100;
    while (history.length < 130) {
      date.setUTCDate(date.getUTCDate() + 1);
      if (date.getUTCDay() === 0 || date.getUTCDay() === 6) continue;
      value *= history.length % 2 === 0 ? 1.002 : 1.001;
      history.push(snapshot(date.toISOString().slice(0, 10), value));
    }

    const result = calculatePortfolioRiskMetrics(history, 7);
    expect(result.observationCount).toBe(129);
    expect(result.sharpeRatio).not.toBeNull();
    expect(result.historicalAnnualReturnRange).not.toBeNull();
  });

  it.each([
    ["1M", 10],
    ["3M", (110 / 95 - 1) * 100],
    ["6M", (110 / 90 - 1) * 100],
    ["1Y", (110 / 90 - 1) * 100],
    ["ALL", (110 / 90 - 1) * 100],
  ] as Array<[HoldingPerformanceRange, number]>)(
    "calculates holding returns for the %s period when a baseline exists",
    (range, expectedReturn) => {
      const history = [
        snapshot("2025-03-19", 90, 90, 7, 90),
        snapshot("2025-12-19", 95, 95, 7, 95),
        snapshot("2026-02-17", 100, 100, 7, 100),
        snapshot("2026-03-19", 108, 100, 7, 108),
      ];

      const result = calculateHoldingPerformance(
        history,
        7,
        [currentHolding],
        range,
        new Date("2026-03-20T12:00:00Z")
      );

      expect(result[0].ticker).toBe("TCS");
      expect(result[0].returnPct).toBeCloseTo(expectedReturn, 2);
    }
  );

  it("does not invent a period return when no historical baseline exists", () => {
    const result = calculateHoldingPerformance(
      [snapshot("2026-03-19", 108, 100, 7, 108)],
      7,
      [currentHolding],
      "1M",
      new Date("2026-03-20T12:00:00Z")
    );

    expect(result).toEqual([]);
  });

  it("calculates period moves from dated live market prices", () => {
    const result = calculateHoldingPricePerformance(
      [currentHolding],
      {
        TCS: [
          { date: "2026-09-10", month: "10 Sep", price: 80, dma_50: 80, dma_200: 80, mid_band: 80 },
          { date: "2026-09-15", month: "15 Sep", price: 90, dma_50: 90, dma_200: 90, mid_band: 90 },
        ],
      },
      "3M",
      new Date("2026-12-11T12:00:00Z")
    );

    expect(result).toHaveLength(1);
    expect(result[0].startDate).toBe("2026-09-10");
    expect(result[0].returnPct).toBeCloseTo(37.5, 5);
  });
});
