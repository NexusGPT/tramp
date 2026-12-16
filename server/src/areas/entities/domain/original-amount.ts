import { V2 } from "@tramp/contracts";

/**
 * The bank's original amount of a movement in another currency (5.6 movement.original_amount, ENT-21): shown beside
 * the booked amount with a marker. A movement with no original amount, or one in its own currency, shows none.
 */
export function originalAmountOf(m: { amount: V2.Money; originalAmount: V2.Money | null }, locale: string): { text: string; marker: true } | null {
  if (m.originalAmount === null || m.originalAmount.currency === m.amount.currency) return null;
  return { text: V2.formatMoney(m.originalAmount, locale), marker: true };
}
