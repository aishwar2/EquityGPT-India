import { calculateXirr, formatSipDate, getNextSipDate } from "@/lib/mutualFundPortfolio";

describe("calculateXirr", () => {
  it("annualizes returns using the recorded investment date", () => {
    const result = calculateXirr(
      [{ date: "2023-01-01", amount: 1000, units: 100, nav: 10 }],
      1000,
      1100,
      new Date("2024-01-01T00:00:00.000Z")
    );

    expect(result).toBeCloseTo(0.1, 3);
  });

  describe("getNextSipDate", () => {
    it("uses the current month when the SIP day has not passed in India", () => {
      expect(getNextSipDate(20, new Date("2024-06-15T12:00:00.000Z"))).toBe("2024-06-20");
    });

    it("moves to the next month after the due date and clamps to month end", () => {
      expect(getNextSipDate(10, new Date("2024-06-15T12:00:00.000Z"))).toBe("2024-07-10");
      expect(getNextSipDate(31, new Date("2024-04-15T12:00:00.000Z"))).toBe("2024-04-30");
    });

    it("handles year rollover, invalid days, and India date formatting", () => {
      expect(getNextSipDate(1, new Date("2024-12-31T12:00:00.000Z"))).toBe("2025-01-01");
      expect(getNextSipDate(32, new Date("2024-06-15T12:00:00.000Z"))).toBeNull();
      expect(formatSipDate("2024-06-20")).toContain("Jun");
    });
  });

  it("omits XIRR when the recorded purchases do not cover the position cost basis", () => {
    const result = calculateXirr(
      [{ date: "2023-01-01", amount: 500, units: 50, nav: 10 }],
      1000,
      1100,
      new Date("2024-01-01T00:00:00.000Z")
    );

    expect(result).toBeNull();
  });

  it("rejects future-dated purchases and empty histories", () => {
    const asOf = new Date("2024-01-01T00:00:00.000Z");
    expect(calculateXirr([], 0, 100, asOf)).toBeNull();
    expect(
      calculateXirr(
        [{ date: "2024-02-01", amount: 100, units: 10, nav: 10 }],
        100,
        110,
        asOf
      )
    ).toBeNull();
  });
});
