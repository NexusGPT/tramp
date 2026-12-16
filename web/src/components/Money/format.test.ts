/* Money is money: the minor units come from the contract, the text is exact, and the split matches the look. */
import { V2 } from "@tramp/contracts";
import { describe, expect, it } from "vitest";
import { decimalString, formatMoney, minorDigits, moneyParts } from "./format";

describe("formatMoney", () => {
  it("writes euro cents as the drawings do", () => {
    expect(formatMoney({ cents: 173140, currency: "EUR" })).toBe("€1,731.40");
    expect(formatMoney({ cents: 509456, currency: "EUR" })).toBe("€5,094.56");
    expect(formatMoney({ cents: 0, currency: "EUR" })).toBe("€0.00");
    expect(formatMoney({ cents: 5, currency: "EUR" })).toBe("€0.05");
  });

  it("splits the minor units off for the small grey part", () => {
    expect(moneyParts({ cents: 509456, currency: "EUR" })).toEqual({ whole: "€5,094", minor: ".56", full: "€5,094.56" });
  });

  it("never rounds through a float: one cent off is one cent off", () => {
    expect(formatMoney({ cents: 173139, currency: "EUR" })).toBe("€1,731.39");
    expect(formatMoney({ cents: Number.MAX_SAFE_INTEGER, currency: "EUR" })).toBe("€90,071,992,547,409.91");
  });

  it("writes a negative difference with a real minus sign, and zero as positive", () => {
    expect(formatMoney({ cents: 11346, currency: "EUR", sign: "negative" })).toBe("−€113.46");
    expect(formatMoney({ cents: 0, currency: "EUR", sign: "positive" })).toBe("€0.00");
  });

  it("follows each currency's own minor units (JPY has none)", () => {
    expect(moneyParts({ cents: 48000, currency: "JPY" })).toEqual({ whole: "JP¥48,000", minor: "", full: "JP¥48,000" });
    expect(formatMoney({ cents: 12345, currency: "USD" })).toBe("US$123.45");
  });

  it("refuses what is not whole minor units", () => {
    expect(() => decimalString(1.5, 2)).toThrow();
    expect(() => decimalString(-1, 2)).toThrow();
  });
});

describe("the minor units come from the contract, not from the browser", () => {
  it("writes HUF and IDR with the contract's 2 minor units (the browser's table says 0)", () => {
    expect(V2.CURRENCY_MINOR_UNITS.HUF).toBe(2);
    expect(moneyParts({ cents: 123456, currency: "HUF" }).minor).toBe(".56");
    expect(moneyParts({ cents: 123456, currency: "IDR" }).minor).toBe(".56");
  });

  it("uses the contract's count for every currency tramp accepts", () => {
    const differ = V2.CURRENCY_LIST.filter((c) => minorDigits(c) !== V2.CURRENCY_MINOR_UNITS[c]);
    expect(V2.CURRENCY_LIST.length).toBeGreaterThan(20);
    expect(differ).toEqual([]);
  });
});
