import { formatPortfolioMonth, getPortfolioMonthKey } from "@/lib/portfolioMonth";

describe("portfolio month labels", () => {
  it("matches the backend's abbreviated month labels to ISO month keys", () => {
    expect(getPortfolioMonthKey("Nov '26")).toBe("2026-11");
    expect(getPortfolioMonthKey("Dec '26")).toBe("2026-12");
  });

  it("keeps ISO month keys compatible and formats both month formats", () => {
    expect(getPortfolioMonthKey("2026-12")).toBe("2026-12");
    expect(formatPortfolioMonth("Dec '26")).toBe("Dec 2026");
    expect(formatPortfolioMonth("not a month")).toBe("not a month");
  });
});
