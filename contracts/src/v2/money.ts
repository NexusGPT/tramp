import { z } from "zod";
import { CURRENCY_MINOR_UNITS, CurrencyCode, IsoDate } from "./primitives.js";

/**
 * THE MONEY RULE of version 2 (docs/spec/multi-entity.md 5.1 and 5.4, 02-REGISTRY.md part 4, docs/DIGEST-V2.md):
 * - an amount is whole MINOR units of its currency (`cents` keeps its name; ISO 4217 exponent: EUR 2, JPY 0), never
 *   negative; a bank movement carries its direction;
 * - a balance or a difference is SignedMoney (cents ≥ 0 plus a sign; zero is always positive);
 * - a rate is millionths of the currency's main unit; an exchange rate is per euro;
 * - a conversion uses the ECB rate of the ITEM'S OWN DATE, else the last earlier published rate within
 *   FX_RATE_LOOKBACK_DAYS; it rounds once, half up, to the target's minor unit, and stores the rate it used.
 */

export const FX_RATE_LOOKBACK_DAYS = 7;

export const Money = z
  .object({
    cents: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).describe("Whole minor units of the currency (EUR cents, JPY yen)."),
    currency: CurrencyCode,
  })
  .strict()
  .describe("An amount: whole minor units of its currency, never negative.");
export type Money = z.infer<typeof Money>;

export const SignedMoney = z
  .object({
    cents: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    currency: CurrencyCode,
    sign: z.enum(["positive", "negative"]),
  })
  .strict()
  .refine((m) => !(m.cents === 0 && m.sign === "negative"), { message: "zero is always positive" })
  .describe("A balance or a difference: minor units, a currency and a sign. Zero is positive.");
export type SignedMoney = z.infer<typeof SignedMoney>;

export const Rate = z
  .object({
    micros: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).describe("Millionths of the currency's main unit."),
    currency: CurrencyCode,
    per: z.enum(["km", "day", "night", "unit", "euro"]),
  })
  .strict()
  .describe("A rate in millionths: 420000 EUR per km is 0.42 EUR a kilometre; per 'euro' is an exchange rate.");
export type Rate = z.infer<typeof Rate>;

function minorUnits(currency: string): number {
  const e = (CURRENCY_MINOR_UNITS as Record<string, number>)[currency];
  if (e === undefined) throw new Error(`unknown currency ${currency}`);
  return e;
}

function sameCurrency(a: { currency: string }, b: { currency: string }): void {
  if (a.currency !== b.currency) throw new Error(`refused: two currencies (${a.currency}, ${b.currency}); convert first with convertMoney`);
}

export function sumMoney(items: readonly Money[]): Money {
  const first = items[0];
  if (!first) throw new Error("refused: a sum of nothing has no currency");
  let total = 0;
  for (const m of items) {
    sameCurrency(first, m);
    total += m.cents;
  }
  if (!Number.isSafeInteger(total)) throw new Error("refused: the sum is beyond the safe integer range");
  return { cents: total, currency: first.currency };
}

function signedValue(m: SignedMoney): number {
  return m.sign === "negative" ? -m.cents : m.cents;
}

function toSigned(value: number, currency: CurrencyCode): SignedMoney {
  return { cents: Math.abs(value), currency, sign: value < 0 ? "negative" : "positive" };
}

/** a − b as SignedMoney; refuses two currencies. */
export function differenceOf(a: Money, b: Money): SignedMoney {
  sameCurrency(a, b);
  return toSigned(a.cents - b.cents, a.currency);
}

/** a + b of two SignedMoney values; refuses two currencies. */
export function addSigned(a: SignedMoney, b: SignedMoney): SignedMoney {
  sameCurrency(a, b);
  return toSigned(signedValue(a) + signedValue(b), a.currency);
}

/** "€1,731.40"; a negative SignedMoney gets a minus sign (U+2212) before the currency sign: "−€250.00". */
export function formatMoney(m: Money | SignedMoney, locale: string): string {
  const digits = minorUnits(m.currency);
  const text = new Intl.NumberFormat(locale, { style: "currency", currency: m.currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(m.cents / 10 ** digits);
  return "sign" in m && m.sign === "negative" ? `−${text}` : text;
}

/** One stored ECB rate (the fx_rate record, reduced to what a conversion reads). */
export interface FxRateRow {
  id: string;
  currency: CurrencyCode;
  rateDate: z.infer<typeof IsoDate>;
  perEuro: Rate;
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** The rate of `currency` for an item dated `itemDate`: that day's, else the last earlier one within the look-back. */
export function pickRate(rates: readonly FxRateRow[], currency: string, itemDate: string): FxRateRow | null {
  let best: FxRateRow | null = null;
  for (const r of rates) {
    if (r.currency !== currency || r.perEuro.per !== "euro" || r.perEuro.currency !== currency) continue;
    const age = daysBetween(r.rateDate, itemDate);
    if (age < 0 || age > FX_RATE_LOOKBACK_DAYS) continue;
    if (best === null || r.rateDate > best.rateDate) best = r;
  }
  return best;
}

export interface Converted {
  money: Money;
  /** The fx_rate ids used, in order (source then target); empty for the same currency. */
  rateIds: string[];
  /** The publication date of the rate used (the source's when both are foreign); null for the same currency. */
  rateDate: string | null;
}

const EURO_MICROS = 1_000_000n;

/**
 * Converts an amount at the ECB rate of the item's own date. One rounding, half up, to the target's minor unit,
 * done in exact integer arithmetic: target = cents × 10^e(to) × perEuro(to) / (10^e(from) × perEuro(from)).
 */
export function convertMoney(money: Money, to: CurrencyCode, itemDate: string, rates: readonly FxRateRow[]): Converted {
  if (money.currency === to) return { money: { ...money }, rateIds: [], rateDate: null };
  const used: FxRateRow[] = [];
  const perEuro = (currency: string): bigint => {
    if (currency === "EUR") return EURO_MICROS;
    const r = pickRate(rates, currency, itemDate);
    if (r === null) throw new Error(`refused: no ECB rate for ${currency} on ${itemDate} or the ${FX_RATE_LOOKBACK_DAYS} days before`);
    if (r.perEuro.micros <= 0) throw new Error(`refused: the rate ${r.id} is zero`);
    used.push(r);
    return BigInt(r.perEuro.micros);
  };
  const fromRate = perEuro(money.currency);
  const toRate = perEuro(to);
  const num = BigInt(money.cents) * 10n ** BigInt(minorUnits(to)) * toRate;
  const den = 10n ** BigInt(minorUnits(money.currency)) * fromRate;
  const rounded = (2n * num + den) / (2n * den); // half up for a non-negative amount
  const cents = Number(rounded);
  if (!Number.isSafeInteger(cents)) throw new Error("refused: the converted amount is beyond the safe integer range");
  return { money: { cents, currency: to }, rateIds: used.map((r) => r.id), rateDate: used[0]?.rateDate ?? null };
}
