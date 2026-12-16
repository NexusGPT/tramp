import { describe, expect, it } from "vitest";
import {
  CURRENCY_MINOR_UNITS,
  FX_RATE_LOOKBACK_DAYS,
  Money,
  Rate,
  SignedMoney,
  addSigned,
  convertMoney,
  differenceOf,
  formatMoney,
  pickRate,
  sumMoney,
} from "../../src/v2/index.js";
import type { FxRateRow } from "../../src/v2/index.js";

/**
 * SPEC SOURCE: docs/spec/multi-entity.md 5.1 (Money in minor units, SignedMoney, Rate), 5.4 (fx_rate), ENT-19 and
 * section 7 constants FX_RATE_LOOKBACK_DAYS and FX_RATE_ROUNDING; 02-REGISTRY.md part 4 "Money".
 * The rate of an item is the ECB rate of the item's own date, else the last earlier published one (within the look-back).
 * All rates below are invented for the test.
 */
const chf13: FxRateRow = { id: "fxr_chf20261113", currency: "CHF", rateDate: "2026-11-13", perEuro: { micros: 931200, currency: "CHF", per: "euro" } };
const chf16: FxRateRow = { id: "fxr_chf20261116", currency: "CHF", rateDate: "2026-11-16", perEuro: { micros: 935000, currency: "CHF", per: "euro" } };
const usd13: FxRateRow = { id: "fxr_usd20261113", currency: "USD", rateDate: "2026-11-13", perEuro: { micros: 1083200, currency: "USD", per: "euro" } };
const jpy13: FxRateRow = { id: "fxr_jpy20261113", currency: "JPY", rateDate: "2026-11-13", perEuro: { micros: 160500000, currency: "JPY", per: "euro" } };
const rates = [chf13, chf16, usd13, jpy13];

describe("Money in minor units of its currency", () => {
  it("V2-MON-01 cents are whole minor units, never negative; the currency is an ISO 4217 code of the list", () => {
    expect(Money.safeParse({ cents: 173140, currency: "EUR" }).success).toBe(true);
    expect(Money.safeParse({ cents: 1000, currency: "JPY" }).success).toBe(true);
    expect(Money.safeParse({ cents: -1, currency: "EUR" }).success).toBe(false);
    expect(Money.safeParse({ cents: 1.5, currency: "EUR" }).success).toBe(false);
    expect(Money.safeParse({ cents: 100, currency: "eur" }).success).toBe(false);
    expect(Money.safeParse({ cents: 100, currency: "XXX" }).success).toBe(false);
    expect(Money.safeParse({ cents: "100", currency: "EUR" }).success).toBe(false);
  });

  it("V2-MON-02 the minor unit follows ISO 4217: EUR 2, JPY 0, KWD 3", () => {
    expect(CURRENCY_MINOR_UNITS.EUR).toBe(2);
    expect(CURRENCY_MINOR_UNITS.JPY).toBe(0);
    expect(CURRENCY_MINOR_UNITS.KWD).toBe(3);
  });

  it("V2-MON-03 a sum refuses two currencies", () => {
    expect(sumMoney([{ cents: 100, currency: "CHF" }, { cents: 250, currency: "CHF" }])).toEqual({ cents: 350, currency: "CHF" });
    expect(() => sumMoney([{ cents: 100, currency: "CHF" }, { cents: 250, currency: "EUR" }])).toThrow(/two currencies/);
  });

  it("V2-MON-04 SignedMoney: a difference carries its sign, zero is positive, a sum of signed values keeps the sign", () => {
    expect(differenceOf({ cents: 100, currency: "EUR" }, { cents: 250, currency: "EUR" })).toEqual({ cents: 150, currency: "EUR", sign: "negative" });
    expect(differenceOf({ cents: 250, currency: "EUR" }, { cents: 250, currency: "EUR" })).toEqual({ cents: 0, currency: "EUR", sign: "positive" });
    expect(addSigned({ cents: 150, currency: "EUR", sign: "negative" }, { cents: 100, currency: "EUR", sign: "positive" })).toEqual({ cents: 50, currency: "EUR", sign: "negative" });
    expect(addSigned({ cents: 150, currency: "EUR", sign: "negative" }, { cents: 150, currency: "EUR", sign: "positive" })).toEqual({ cents: 0, currency: "EUR", sign: "positive" });
    expect(() => differenceOf({ cents: 1, currency: "EUR" }, { cents: 1, currency: "CHF" })).toThrow(/two currencies/);
    expect(SignedMoney.safeParse({ cents: 0, currency: "EUR", sign: "negative" }).success).toBe(false);
  });

  it("V2-MON-05 a rate is millionths of the main unit; an exchange rate is per euro", () => {
    expect(Rate.safeParse({ micros: 420000, currency: "EUR", per: "km" }).success).toBe(true);
    expect(Rate.safeParse({ micros: 0.5, currency: "EUR", per: "km" }).success).toBe(false);
  });

  it("V2-MON-06 formatMoney writes a negative value with a minus before the currency sign", () => {
    expect(formatMoney({ cents: 25000, currency: "EUR", sign: "negative" }, "en-GB")).toBe("−€250.00");
    expect(formatMoney({ cents: 173140, currency: "EUR" }, "en-GB")).toBe("€1,731.40");
  });
});

describe("conversion at the ECB rate of the item's own date", () => {
  it("V2-FX-01 CHF 100.00 dated Sunday 15 Nov uses the rate of Friday 13 Nov (ENT-19), rounded half up once", () => {
    const out = convertMoney({ cents: 10000, currency: "CHF" }, "EUR", "2026-11-15", rates);
    // 100 / 0.9312 = 107.3883… EUR → 10739 cents
    expect(out.money).toEqual({ cents: 10739, currency: "EUR" });
    expect(out.rateDate).toBe("2026-11-13");
    expect(out.rateIds).toEqual(["fxr_chf20261113"]);
  });

  it("V2-FX-02 an item dated on a publication day uses that day's rate, never a later one", () => {
    expect(convertMoney({ cents: 10000, currency: "CHF" }, "EUR", "2026-11-16", rates).rateDate).toBe("2026-11-16");
    expect(pickRate(rates, "CHF", "2026-11-14")?.id).toBe("fxr_chf20261113");
    expect(pickRate(rates, "CHF", "2026-11-12")).toBeNull();
  });

  it("V2-FX-03 past the look-back of FX_RATE_LOOKBACK_DAYS there is no rate: the conversion refuses", () => {
    expect(FX_RATE_LOOKBACK_DAYS).toBe(7);
    expect(pickRate(rates, "CHF", "2026-11-20")?.id).toBe("fxr_chf20261116");
    expect(pickRate(rates, "CHF", "2026-11-23")?.id).toBe("fxr_chf20261116");
    expect(pickRate(rates, "CHF", "2026-11-24")).toBeNull();
    expect(() => convertMoney({ cents: 1, currency: "CHF" }, "EUR", "2026-11-24", rates)).toThrow(/no ECB rate/);
  });

  it("V2-FX-04 minor units differ by currency: JPY has none", () => {
    // 1000 JPY / 160.5 = 6.2305 EUR → 623 cents
    expect(convertMoney({ cents: 1000, currency: "JPY" }, "EUR", "2026-11-13", rates).money).toEqual({ cents: 623, currency: "EUR" });
    // 100.00 EUR × 160.5 = 16050 JPY → 16050 (no minor unit)
    expect(convertMoney({ cents: 10000, currency: "EUR" }, "JPY", "2026-11-13", rates).money).toEqual({ cents: 16050, currency: "JPY" });
  });

  it("V2-FX-05 half up: exactly half a minor unit rounds up", () => {
    const two: FxRateRow = { id: "fxr_tst20261113", currency: "CHF", rateDate: "2026-11-13", perEuro: { micros: 2000000, currency: "CHF", per: "euro" } };
    expect(convertMoney({ cents: 1, currency: "CHF" }, "EUR", "2026-11-13", [two]).money).toEqual({ cents: 1, currency: "EUR" });
    expect(convertMoney({ cents: 3, currency: "CHF" }, "EUR", "2026-11-13", [two]).money).toEqual({ cents: 2, currency: "EUR" });
  });

  it("V2-FX-06 two foreign currencies convert through the euro with one rounding, and name both rates", () => {
    // 100 CHF → EUR 107.3883… → USD × 1.0832 = 116.3230… → 11632 cents (one rounding, at the end)
    const out = convertMoney({ cents: 10000, currency: "CHF" }, "USD", "2026-11-13", rates);
    expect(out.money).toEqual({ cents: 11632, currency: "USD" });
    expect(out.rateIds).toEqual(["fxr_chf20261113", "fxr_usd20261113"]);
  });

  it("V2-FX-07 the same currency needs no rate", () => {
    expect(convertMoney({ cents: 173140, currency: "EUR" }, "EUR", "2026-11-15", [])).toEqual({ money: { cents: 173140, currency: "EUR" }, rateIds: [], rateDate: null });
  });
});
