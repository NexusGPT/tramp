import { brusselsDateTime } from "../../../ports/clock.js";

/** Calendar arithmetic on ISO dates (YYYY-MM-DD), in UTC so that no daylight saving shift moves a day. */

const DAY_MS = 86_400_000;

function toUtc(date: string): number {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d);
}

/** The date `days` after `date` (negative: before). */
export function addDays(date: string, days: number): string {
  return new Date(toUtc(date) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to` (positive when `to` is later). */
export function daysBetween(from: string, to: string): number {
  return Math.round((toUtc(to) - toUtc(from)) / DAY_MS);
}

/**
 * The due date of a bill with no due date of its own (vendors.md SUP-12): its issue date plus the supplier's
 * payment terms in days. A bill of 3 Dec 2026 with 30-day terms is due 2 Jan 2027.
 */
export function dueDateFromTerms(issuedOn: string, termsDays: number): string {
  return addDays(issuedOn, termsDays);
}

/** The instant `minutes` after `nowIso`, written with the Brussels offset like every instant of the contract. */
export function instantAfterMinutes(nowIso: string, minutes: number): string {
  return brusselsDateTime(new Date(new Date(nowIso).getTime() + minutes * 60_000));
}

/** True when the instant `at` lies at or before `now`. */
export function isPast(at: string, now: string): boolean {
  return new Date(at).getTime() <= new Date(now).getTime();
}
