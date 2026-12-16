import type { Money } from "./primitives.js";
import type { TodoItem } from "./api/views.js";

/**
 * The arithmetic of the shared numbers (docs/CONTRACT.md "## Shared numbers"). The SQL that selects the rows
 * lives in docs/CONTRACT.md; every screen's number is built from those rows with these functions, never a
 * second way. Integers only: no float ever touches money.
 */

export const EUR_ZERO: Money = { cents: 0, currency: "EUR" };

export function sumMoney(amounts: readonly Money[]): Money {
  let cents = 0;
  for (const a of amounts) cents += a.cents;
  if (!Number.isSafeInteger(cents)) throw new RangeError("money sum exceeds the safe integer range");
  return { cents, currency: "EUR" };
}

/** round-half-up(100 × part / whole), an integer; null when whole is 0. 60 of 64 → 94. */
export function percentHalfUp(part: number, whole: number): number | null {
  if (!Number.isInteger(part) || !Number.isInteger(whole) || part < 0 || whole < 0 || part > whole) {
    throw new RangeError(`percentHalfUp needs integers 0 <= part <= whole, got ${part}/${whole}`);
  }
  if (whole === 0) return null;
  return Math.floor((200 * part + whole) / (2 * whole));
}

/** Shared number 1 from the To do rows: count = rows, total = sum of row amounts, each row counted once. */
export function waitingOf(items: readonly TodoItem[]): { count: number; total: Money } {
  return { count: items.length, total: sumMoney(items.map((i) => i.amount)) };
}

/** Group: each row's share of the group's waiting total. */
export function shareOfTotal(part: Money, whole: Money): number {
  return percentHalfUp(part.cents, whole.cents) ?? 0;
}

/** Display rule, one place: €7,706.13 (comma thousands, dot cents, euro sign first). Screens may split at the cents for type size only. */
export function formatEuro(m: Money): string {
  const euros = Math.floor(m.cents / 100);
  const cents = String(m.cents % 100).padStart(2, "0");
  const grouped = String(euros).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `€${grouped}.${cents}`;
}
