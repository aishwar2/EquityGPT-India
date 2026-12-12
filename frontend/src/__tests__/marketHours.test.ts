import {
  formatCountdownDuration,
  getAllMarketCountdowns,
  getLastTradingSessionDate,
} from "@/lib/marketHours";

describe("3-Market Opening & Closing Countdowns (NSE, BSE, MCX)", () => {
  test("formats countdown durations cleanly including multi-day weekends", () => {
    expect(formatCountdownDuration(3661)).toBe("01:01:01");
    expect(formatCountdownDuration(90061)).toBe("1d 01:01:01");
  });

  test("marks NSE, BSE, and MCX OPEN during mid-day IST trading hours", () => {
    // Wed Dec 9 2026 12:30:00 IST == 07:00:00 UTC
    const nowUtc = new Date("2026-12-09T07:00:00Z");
    const markets = Object.fromEntries(getAllMarketCountdowns(nowUtc).map((m) => [m.market, m]));

    expect(markets.NSE.status).toBe("OPEN");
    expect(markets.NSE.countdownLabel).toBe("Closes in");
    expect(markets.NSE.formattedCountdown).toBe("03:00:00");

    expect(markets.BSE.status).toBe("OPEN");
    expect(markets.BSE.formattedCountdown).toBe("03:00:00");

    expect(markets.MCX.status).toBe("OPEN");
    expect(markets.MCX.countdownLabel).toBe("Closes in");
    expect(markets.MCX.formattedCountdown).toBe("11:00:00");
  });

  test("handles PRE-OPEN for NSE/BSE while MCX is OPEN at 09:05 IST", () => {
    const nowUtc = new Date("2026-12-09T03:35:00Z");
    const markets = Object.fromEntries(getAllMarketCountdowns(nowUtc).map((m) => [m.market, m]));

    expect(markets.NSE.status).toBe("PRE-OPEN");
    expect(markets.NSE.countdownLabel).toBe("Opens in");
    expect(markets.NSE.formattedCountdown).toBe("00:10:00");
    expect(markets.BSE.status).toBe("PRE-OPEN");
    expect(markets.MCX.status).toBe("OPEN");
  });

  test("rolls over weekend closed countdown to Monday morning IST", () => {
    // Sat Dec 12 2026 12:00:00 IST == 06:30:00 UTC
    const satUtc = new Date("2026-12-12T06:30:00Z");
    const markets = Object.fromEntries(getAllMarketCountdowns(satUtc).map((m) => [m.market, m]));

    expect(markets.NSE.status).toBe("CLOSED");
    expect(markets.NSE.countdownLabel).toBe("Opens in");
    expect(markets.NSE.nextEventIst).toContain("Mon");
    expect(markets.MCX.status).toBe("CLOSED");
    expect(markets.MCX.nextEventIst).toContain("Mon");
    expect(getLastTradingSessionDate(satUtc)).toBe("2026-12-11");
  });

  test("keeps MCX closed on public holidays and reports the previous session", () => {
    // Fri Dec 25 2026 12:00 IST is a public holiday.
    const holidayUtc = new Date("2026-12-25T06:30:00Z");
    const markets = Object.fromEntries(getAllMarketCountdowns(holidayUtc).map((m) => [m.market, m]));

    expect(markets.MCX.status).toBe("CLOSED");
    expect(markets.MCX.nextEventIst).toContain("Mon 28 Dec");
    expect(getLastTradingSessionDate(holidayUtc)).toBe("2026-12-24");
  });
});
