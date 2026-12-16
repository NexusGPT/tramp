import { V2 } from "@tramp/contracts";

/** multi-entity.md constant: a foreign document within 2% of the converted amount is an uncertain pair, never sure. */
export const FOREIGN_MATCH_TOLERANCE_PERCENT = 2;

export type PairLevel = "sure" | "uncertain" | "none";

/**
 * Rule 8 (ENT-23): "A document sure-pairs a movement only in the same currency." A movement whose bank original
 * amount is in the document's currency compares in that currency (equal = sure). With no such original, the document
 * is converted at the ECB rate of the movement's date; within the tolerance it is only uncertain. With no rate it is
 * none: nothing can be said. The amount part only; the matching engine adds its other signals.
 */
export function foreignPairLevel(i: { document: V2.Money; movement: V2.Money; originalAmount: V2.Money | null; date: string; rates: readonly V2.FxRateRow[] }): PairLevel {
  if (i.document.currency === i.movement.currency) return i.document.cents === i.movement.cents ? "sure" : "none";
  if (i.originalAmount !== null && i.originalAmount.currency === i.document.currency) return i.originalAmount.cents === i.document.cents ? "sure" : "none";
  let converted: V2.Money;
  try {
    converted = V2.convertMoney(i.document, i.movement.currency, i.date, i.rates).money;
  } catch {
    return "none";
  }
  const gap = Math.abs(converted.cents - i.movement.cents) * 100;
  return gap <= FOREIGN_MATCH_TOLERANCE_PERCENT * i.movement.cents ? "uncertain" : "none";
}
