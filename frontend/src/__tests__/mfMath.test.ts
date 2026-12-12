import {
  calculateMutualFundHolding,
  calculateMutualFundPortfolio,
  computeXirr,
} from "@/utils/mfMath";

describe("mutual fund valuation math", () => {
  it("calculates units, weighted average NAV, value, and absolute return", () => {
    const result = calculateMutualFundHolding(
      [
        { date: "2024-01-01", amount: 1000, units: 10, nav: 100 },
        { date: "2024-02-01", amount: 500, units: 5, nav: 100 },
      ],
      110,
      "2024-03-01",
      "2024-03-01"
    );

    expect(result.status).toBe("ACTIVE");
    expect(result.total_units).toBe(15);
    expect(result.total_invested).toBe(1500);
    expect(result.weighted_avg_nav).toBe(100);
    expect(result.current_value).toBe(1650);
    expect(result.unrealized_pnl).toBe(150);
    expect(result.absolute_return_pct).toBe(10);
  });

  it("excludes future transactions and marks empty holdings as upcoming", () => {
    const result = calculateMutualFundHolding(
      [{ date: "2027-01-10", amount: 1000, units: 10, nav: 100 }],
      110,
      "2026-12-01",
      "2026-12-01"
    );

    expect(result.status).toBe("UPCOMING_SIP");
    expect(result.total_units).toBe(0);
    expect(result.total_invested).toBe(0);
    expect(result.current_value).toBe(0);
    expect(result.unrealized_pnl).toBeNull();
    expect(result.xirr).toBeNull();
  });

  it("uses the absolute return label for holdings under 30 days", () => {
    const result = calculateMutualFundHolding(
      [{ date: "2024-01-01", amount: 1000, units: 10, nav: 100 }],
      101,
      "2024-01-30",
      "2024-01-30"
    );

    expect(result.holding_days).toBe(29);
    expect(result.xirr_label).toBe("Absolute Return (Holding < 30d)");
    expect(result.xirr).toBeNull();
  });

  it("solves annualized XIRR for a two-year cash flow", () => {
    const result = computeXirr(
      [{ date: "2022-01-01", amount: 1000, units: 10, nav: 100 }],
      1210,
      "2024-01-01"
    );

    expect(result).toBeCloseTo(0.1, 5);
  });

  it("does not invent an annualized rate when all cash flows share a date", () => {
    expect(
      computeXirr(
        [{ date: "2024-01-01", amount: 1000, units: 10, nav: 100 }],
        1000,
        "2024-01-01"
      )
    ).toBeNull();
  });

  it("aggregates only active holdings and their transactions", () => {
    const result = calculateMutualFundPortfolio([
      {
        transactions: [{ date: "2024-01-01", amount: 1000, units: 10, nav: 100 }],
        latest_nav: 110,
        latest_nav_date: "2024-03-01",
        today: "2024-03-01",
      },
      {
        transactions: [{ date: "2027-01-10", amount: 500, units: 5, nav: 100 }],
        latest_nav: 110,
        latest_nav_date: "2024-03-01",
        today: "2024-03-01",
      },
    ]);

    expect(result.invested).toBe(1000);
    expect(result.current_value).toBe(1100);
    expect(result.unrealized_pnl).toBe(100);
    expect(result.return_pct).toBe(10);
  });
});
