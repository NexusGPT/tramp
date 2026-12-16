import { V2 } from "@tramp/contracts";
import type { Money } from "@tramp/contracts";
import { areaPort } from "../../ports/v2/index.js";
import type { StepNumber } from "./types.js";

/** An amount in any of tramp's currencies, as a bill holds it (multi-entity.md 5.6). */
export interface AnyMoney {
  cents: number;
  currency: string;
}

/**
 * How many approval steps a bill needs (docs/CONTRACT.md "### 3. Other numbers", "Bill steps"):
 * 1 below the entity's threshold, 2 at or above it, 1 in lone-person mode.
 * Threshold €500.00: €499.99 → 1, €500.00 → 2. The total is compared in the threshold's currency (rule 5).
 */
export function stepsRequired(total: AnyMoney, threshold: Money, loneMode: boolean): StepNumber {
  if (loneMode) return 1;
  return isAtOrAboveThreshold(total, threshold) ? 2 : 1;
}

/**
 * Integer cents compared directly, in ONE currency. A total in another currency than the threshold's is one that
 * could not be converted (thresholdTotal found no ECB rate): it counts as at or above, so the bill takes two steps,
 * never one step on a guess (multi-entity.md rule 5). Raw cents are never compared across two currencies.
 */
export function isAtOrAboveThreshold(total: AnyMoney, threshold: Money): boolean {
  if (total.currency !== threshold.currency) return true;
  return total.cents >= threshold.cents;
}

/** Why a bill takes two steps without its total being compared, for the approval screen; null when it was compared. */
export function thresholdWhy(total: AnyMoney, threshold: Money): string | null {
  return total.currency === threshold.currency ? null : `the ${total.currency} total could not be converted to ${threshold.currency}: two steps`;
}

export interface ThresholdTotal {
  /** The total in the threshold's currency, or the bill's own total when no rate converts it. */
  total: AnyMoney;
  rateId: string | null;
  rateDate: string | null;
  why: string | null;
}

/**
 * The total a threshold is compared with (rule 5): the bill's own total in the threshold's currency; another currency
 * converted at the ECB rate of the bill's date, the last published on or before it within FX_RATE_LOOKBACK_DAYS,
 * through the fx area port of multi-entity.md (rounded once, half up). With no rate, the bill keeps its own total and
 * says why: isAtOrAboveThreshold then gives two steps. The bill read side (svc-bills-intake's bill-rows) calls it.
 */
export async function thresholdTotal(bill: { total: AnyMoney; issuedOn: string | null }, thresholdCurrency: string): Promise<ThresholdTotal> {
  if (bill.total.currency === thresholdCurrency) return { total: bill.total, rateId: null, rateDate: null, why: null };
  const from = V2.CurrencyCode.safeParse(bill.total.currency);
  const to = V2.CurrencyCode.safeParse(thresholdCurrency);
  if (!from.success || !to.success || bill.issuedOn === null) {
    return { total: bill.total, rateId: null, rateDate: null, why: `the ${bill.total.currency} total has no date or currency to convert: two steps` };
  }
  const rates = await areaPort("fx").ratesAround({ currencies: [from.data, to.data], date: bill.issuedOn });
  try {
    const c = V2.convertMoney({ cents: bill.total.cents, currency: from.data }, to.data, bill.issuedOn, rates);
    return { total: c.money, rateId: c.rateIds[0] ?? null, rateDate: c.rateDate, why: null };
  } catch (e) {
    const why = e instanceof Error ? e.message.replace(/^refused: /, "") : String(e);
    return { total: bill.total, rateId: null, rateDate: null, why: `${why}: two steps` };
  }
}
