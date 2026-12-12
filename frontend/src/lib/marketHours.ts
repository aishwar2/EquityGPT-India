export type MarketCode = "NSE" | "BSE" | "MCX";
export type MarketSessionStatus = "OPEN" | "PRE-OPEN" | "CLOSED";

export interface MarketCountdownState {
  market: MarketCode;
  fullName: string;
  segment: string;
  status: MarketSessionStatus;
  countdownLabel: "Closes in" | "Opens in";
  remainingSeconds: number;
  formattedCountdown: string;
  openTimeIst: string;
  closeTimeIst: string;
  nextEventIst: string;
  progressPct: number;
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

// Major Indian exchange holidays (YYYY-MM-DD in IST)
export const INDIAN_MARKET_HOLIDAYS = new Set<string>([
  "2026-01-26",
  "2026-03-03",
  "2026-03-26",
  "2026-03-31",
  "2026-04-03",
  "2026-04-14",
  "2026-05-01",
  "2026-08-15",
  "2026-10-02",
  "2026-10-20",
  "2026-11-10",
  "2026-11-24",
  "2026-12-25",
]);

function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, "0");
}

export function formatCountdownDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (days > 0) {
    return `${days}d ${pad2(hours)}:${pad2(mins)}:${pad2(secs)}`;
  }
  return `${pad2(hours)}:${pad2(mins)}:${pad2(secs)}`;
}

interface IstParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  weekday: number; // 0=Sun..6=Sat
  hour: number;
  minute: number;
  second: number;
  isoDate: string;
}

export function getIstParts(nowUtc: Date): IstParts {
  const ist = new Date(nowUtc.getTime() + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const month = ist.getUTCMonth() + 1;
  const day = ist.getUTCDate();
  const weekday = ist.getUTCDay();
  const hour = ist.getUTCHours();
  const minute = ist.getUTCMinutes();
  const second = ist.getUTCSeconds();
  const isoDate = `${year}-${pad2(month)}-${pad2(day)}`;
  return { year, month, day, weekday, hour, minute, second, isoDate };
}

function isUsDstForIstDate(year: number, month: number, day: number): boolean {
  // 2nd Sunday of March
  const mar1 = new Date(Date.UTC(year, 2, 1)).getUTCDay();
  const marSun2 = 1 + ((7 - mar1) % 7) + 7;
  // 1st Sunday of November
  const nov1 = new Date(Date.UTC(year, 10, 1)).getUTCDay();
  const novSun1 = 1 + ((7 - nov1) % 7);
  const key = month * 100 + day;
  return key >= 300 + marSun2 && key < 1100 + novSun1;
}

function isTradingDay(year: number, month: number, day: number): boolean {
  const dt = new Date(Date.UTC(year, month - 1, day));
  const wd = dt.getUTCDay();
  if (wd === 0 || wd === 6) return false;
  const iso = `${year}-${pad2(month)}-${pad2(day)}`;
  return !INDIAN_MARKET_HOLIDAYS.has(iso);
}

export function getLastTradingSessionDate(nowUtc: Date = new Date()): string {
  const ist = getIstParts(nowUtc);
  const isAfterMarketClose =
    ist.hour > 15 || (ist.hour === 15 && ist.minute >= 30);
  if (isTradingDay(ist.year, ist.month, ist.day) && isAfterMarketClose) {
    return ist.isoDate;
  }

  const cursor = new Date(Date.UTC(ist.year, ist.month - 1, ist.day));
  for (let offset = 0; offset < 370; offset += 1) {
    cursor.setUTCDate(cursor.getUTCDate() - 1);
    const year = cursor.getUTCFullYear();
    const month = cursor.getUTCMonth() + 1;
    const day = cursor.getUTCDate();
    if (isTradingDay(year, month, day)) {
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }
  }
  return ist.isoDate;
}

function istDateTimeToUtcMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second = 0
): number {
  return Date.UTC(year, month - 1, day, hour, minute, second) - IST_OFFSET_MS;
}

function nextTradingDayDate(year: number, month: number, day: number): { year: number; month: number; day: number; label: string } {
  const cursor = new Date(Date.UTC(year, month - 1, day));
  for (let i = 1; i <= 10; i++) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    const y = cursor.getUTCFullYear();
    const m = cursor.getUTCMonth() + 1;
    const d = cursor.getUTCDate();
    if (isTradingDay(y, m, d)) {
      const weekdayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
      const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      const label = `${weekdayNames[cursor.getUTCDay()]} ${pad2(d)} ${monthNames[m - 1]}`;
      return { year: y, month: m, day: d, label };
    }
  }
  return { year, month, day: day + 1, label: "Next Session" };
}

export function getAllMarketCountdowns(nowUtc: Date = new Date()): MarketCountdownState[] {
  const ist = getIstParts(nowUtc);
  const nowMs = nowUtc.getTime();
  const tradingToday = isTradingDay(ist.year, ist.month, ist.day);
  const mcxCloseHour = 23;
  const mcxCloseMin = isUsDstForIstDate(ist.year, ist.month, ist.day) ? 55 : 30;

  const specs: Array<{
    market: MarketCode;
    fullName: string;
    segment: string;
    preOpenHour: number | null;
    preOpenMin: number | null;
    openHour: number;
    openMin: number;
    closeHour: number;
    closeMin: number;
  }> = [
    {
      market: "NSE",
      fullName: "National Stock Exchange",
      segment: "Equities · F&O · IPO",
      preOpenHour: 9,
      preOpenMin: 0,
      openHour: 9,
      openMin: 15,
      closeHour: 15,
      closeMin: 30,
    },
    {
      market: "BSE",
      fullName: "Bombay Stock Exchange",
      segment: "Equities · Sensex · SME",
      preOpenHour: 9,
      preOpenMin: 0,
      openHour: 9,
      openMin: 15,
      closeHour: 15,
      closeMin: 30,
    },
    {
      market: "MCX",
      fullName: "Multi Commodity Exchange",
      segment: "Gold · Silver · Crude",
      preOpenHour: null,
      preOpenMin: null,
      openHour: 9,
      openMin: 0,
      closeHour: mcxCloseHour,
      closeMin: mcxCloseMin,
    },
  ];

  return specs.map((spec) => {
    const todayOpenMs = istDateTimeToUtcMs(ist.year, ist.month, ist.day, spec.openHour, spec.openMin, 0);
    const todayCloseMs = istDateTimeToUtcMs(ist.year, ist.month, ist.day, spec.closeHour, spec.closeMin, 0);
    const todayPreOpenMs =
      spec.preOpenHour !== null && spec.preOpenMin !== null
        ? istDateTimeToUtcMs(ist.year, ist.month, ist.day, spec.preOpenHour, spec.preOpenMin, 0)
        : null;

    const openTimeIst = `${pad2(spec.openHour)}:${pad2(spec.openMin)} IST`;
    const closeTimeIst = `${pad2(spec.closeHour)}:${pad2(spec.closeMin)} IST`;

    let status: MarketSessionStatus = "CLOSED";
    let countdownLabel: "Closes in" | "Opens in" = "Opens in";
    let targetMs = todayOpenMs;
    let nextEventIst = `Today, ${openTimeIst}`;
    let progressPct = 0;

    if (tradingToday && nowMs >= todayOpenMs && nowMs < todayCloseMs) {
      status = "OPEN";
      countdownLabel = "Closes in";
      targetMs = todayCloseMs;
      nextEventIst = `Today, ${closeTimeIst}`;
      progressPct = Math.round(Math.min(100, Math.max(0, ((nowMs - todayOpenMs) / (todayCloseMs - todayOpenMs)) * 100)));
    } else if (tradingToday && todayPreOpenMs !== null && nowMs >= todayPreOpenMs && nowMs < todayOpenMs) {
      status = "PRE-OPEN";
      countdownLabel = "Opens in";
      targetMs = todayOpenMs;
      nextEventIst = `Today, ${openTimeIst}`;
    } else if (tradingToday && nowMs < todayOpenMs) {
      status = "CLOSED";
      countdownLabel = "Opens in";
      targetMs = todayOpenMs;
      nextEventIst = `Today, ${openTimeIst}`;
    } else {
      status = "CLOSED";
      countdownLabel = "Opens in";
      const nextDay = nextTradingDayDate(ist.year, ist.month, ist.day);
      targetMs = istDateTimeToUtcMs(nextDay.year, nextDay.month, nextDay.day, spec.openHour, spec.openMin, 0);
      nextEventIst = `${nextDay.label}, ${openTimeIst}`;
    }

    const remainingSeconds = Math.max(0, Math.floor((targetMs - nowMs) / 1000));
    return {
      market: spec.market,
      fullName: spec.fullName,
      segment: spec.segment,
      status,
      countdownLabel,
      remainingSeconds,
      formattedCountdown: formatCountdownDuration(remainingSeconds),
      openTimeIst,
      closeTimeIst,
      nextEventIst,
      progressPct,
    };
  });
}

export function formatIstClock(nowUtc: Date = new Date()): string {
  const ist = getIstParts(nowUtc);
  return `${pad2(ist.hour)}:${pad2(ist.minute)}:${pad2(ist.second)} IST`;
}
