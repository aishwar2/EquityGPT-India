const monthNumbers: Record<string, string> = {
  jan: "01",
  feb: "02",
  mar: "03",
  apr: "04",
  may: "05",
  jun: "06",
  jul: "07",
  aug: "08",
  sep: "09",
  oct: "10",
  nov: "11",
  dec: "12",
};

export function getPortfolioMonthKey(month: string): string | null {
  const isoMatch = /^(\d{4})-(0[1-9]|1[0-2])(?:$|-)/.exec(month);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}`;

  const labelMatch = /^([A-Za-z]{3})\s+['’](\d{2}|\d{4})$/.exec(month.trim());
  if (!labelMatch) return null;
  const monthNumber = monthNumbers[labelMatch[1].toLowerCase()];
  if (!monthNumber) return null;

  const year = labelMatch[2].length === 2 ? `20${labelMatch[2]}` : labelMatch[2];
  return `${year}-${monthNumber}`;
}

export function formatPortfolioMonth(month: string): string {
  const key = getPortfolioMonthKey(month);
  if (!key) return month;

  const [year, monthNumber] = key.split("-");
  return new Intl.DateTimeFormat("en-IN", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${year}-${monthNumber}-01T00:00:00Z`));
}
