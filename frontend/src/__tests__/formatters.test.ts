import { allotmentTone, applyTone, formatCrores, formatINR, formatSignedPct, formatUserHandle, ratingTone } from "@/lib/utils";

describe("MarketMitra INR & rating formatters", () => {
  test("formats Indian Rupees with comma grouping", () => {
    expect(formatINR(125430.5)).toBe("₹1,25,430.50");
    expect(formatINR(-420.1)).toBe("-₹420.10");
  });

  test("formats Crores and Lakh Crores cleanly", () => {
    expect(formatCrores(1756840)).toBe("₹17.57L Cr");
    expect(formatCrores(39920)).toBe("₹39,920 Cr");
  });

  test("formats signed percentage", () => {
    expect(formatSignedPct(2.456)).toBe("+2.46%");
    expect(formatSignedPct(-1.2)).toBe("-1.20%");
  });

  test("returns appropriate tone classes for ratings", () => {
    expect(ratingTone("Strong Buy")).toContain("emerald");
    expect(ratingTone("Hold")).toContain("amber");
    expect(ratingTone("Sell")).toContain("rose");
    expect(ratingTone("Low Risk")).toContain("emerald");
    expect(ratingTone("High Risk")).toContain("rose");
  });

  test("returns appropriate tone classes for IPO allotment chances", () => {
    expect(allotmentTone("High")).toContain("emerald");
    expect(allotmentTone("Medium")).toContain("amber");
    expect(allotmentTone("Low")).toContain("rose");
  });

  test("returns appropriate tone classes for IPO apply decisions", () => {
    expect(applyTone("Apply")).toContain("emerald");
    expect(applyTone("Apply (Listing Gains)")).toContain("emerald");
    expect(applyTone("Neutral / Wait")).toContain("amber");
    expect(applyTone("Avoid")).toContain("rose");
  });

  test("formats usernames and emails cleanly without double @", () => {
    expect(formatUserHandle("aishwar")).toBe("@aishwar");
    expect(formatUserHandle("priya@example.com")).toBe("priya@example.com");
    expect(formatUserHandle("")).toBe("");
  });
});
