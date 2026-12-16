import { IsoDate } from "@tramp/contracts";

/**
 * Calendar-day arithmetic on ISO dates (YYYY-MM-DD, already Brussels dates: docs/CONTRACT.md "## Dates").
 * A date is a whole calendar day, so the sums run in UTC and no daylight-saving change can shift a day.
 */

const DAY_MS = 86_400_000;

function toUtcMs(date: IsoDate): number {
  const parsed = IsoDate.safeParse(date);
  if (!parsed.success) throw new RangeError(`not a calendar date: ${JSON.stringify(date)}`);
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d);
}

/** The date `days` calendar days after `date` (negative = before). */
export function addDays(date: IsoDate, days: number): IsoDate {
  if (!Number.isInteger(days)) throw new RangeError(`days must be a whole number: ${days}`);
  return new Date(toUtcMs(date) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Calendar days from `from` to `to` (to − from); negative when `to` is earlier. */
export function daysBetween(from: IsoDate, to: IsoDate): number {
  return Math.round((toUtcMs(to) - toUtcMs(from)) / DAY_MS);
}
