import { V2 } from "@tramp/contracts";

/** The line a converted total carries (rule 2, ENT-20); a total with nothing converted carries none. */
export const CONVERTED_NOTE = "converted at ECB rates of each item's date";

export interface GroupTotal {
  total: V2.Money;
  note: string | null;
  /** Every rate used, so a stored total keeps its rates (rule 4). */
  rateIds: string[];
}

/**
 * A total across entities in the reporting currency: each item at the ECB rate of its own date, one rounding per
 * item (convertMoney), then a same-currency sum. An item with no rate within the look-back refuses the whole total
 * ("refused: no ECB rate ..."), so a screen shows "rate unavailable" and never a partial figure.
 */
export function groupTotal(items: ReadonlyArray<{ money: V2.Money; date: string }>, to: V2.CurrencyCode, rates: readonly V2.FxRateRow[]): GroupTotal {
  const converted = items.map((item) => V2.convertMoney(item.money, to, item.date, rates));
  const rateIds = [...new Set(converted.flatMap((c) => c.rateIds))];
  const total = converted.length === 0 ? { cents: 0, currency: to } : V2.sumMoney(converted.map((c) => c.money));
  return { total, note: rateIds.length > 0 ? CONVERTED_NOTE : null, rateIds };
}
