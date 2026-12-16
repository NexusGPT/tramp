import { SUP_ENDING_SOON_DAYS, SUP_REMINDER_DAYS } from "./constants.js";
import { addDays, daysBetween } from "./dates.js";

/** The contract fields the shown values are computed from (the `contract` store, vendors.md:311). */
export interface ContractDates {
  status: string;
  endOn: string | null;
  lastDateToAct: string | null;
}

/** Statuses a person or a renewal set; the dates never override them. */
const DECIDED = new Set(["renewed", "not_renewing", "merged"]);

/**
 * The status shown for a contract on `today` (vendors.md SUP-35): `ended` after its end, `ending_soon` within
 * SUP_ENDING_SOON_DAYS of it, else `active`. A status a person or a renewal set stays as it is.
 */
export function shownStatus(c: ContractDates, today: string): string {
  if (DECIDED.has(c.status) || c.endOn === null) return c.status;
  const left = daysBetween(today, c.endOn);
  if (left < 0) return "ended";
  return left <= SUP_ENDING_SOON_DAYS ? "ending_soon" : "active";
}

/** Days from `today` to the end (SUP-35: 31 Jan 2027 on 17 Nov 2026 is 75); null without an end. */
export function daysLeft(c: ContractDates, today: string): number | null {
  return c.endOn === null ? null : daysBetween(today, c.endOn);
}

/** The words of the days left, as W12 shows them: "75 days left", "1 day left", "Ended". */
export function daysLeftLabel(days: number | null): string | null {
  if (days === null) return null;
  if (days < 0) return "Ended";
  return days === 1 ? "1 day left" : `${days} days left`;
}

/**
 * The reminder due on `today` (vendors.md SUP-45): N days before the last date to act, else before the end, for each
 * N of SUP_REMINDER_DAYS. Null when none is due that day.
 */
export function reminderDue(c: ContractDates, today: string): { days: number; base: "last_date_to_act" | "end"; on: string } | null {
  const base = c.lastDateToAct !== null ? "last_date_to_act" : "end";
  const date = c.lastDateToAct ?? c.endOn;
  if (date === null || DECIDED.has(c.status)) return null;
  for (const days of SUP_REMINDER_DAYS) if (addDays(date, -days) === today) return { days, base, on: date };
  return null;
}

/** The share of the total paid, in whole percent rounded down (SUP-48: €4,000.00 of €4,800.00 is 83). */
export function usePercent(paidCents: number, totalCents: number): number | null {
  if (totalCents <= 0) return null;
  return Math.floor((paidCents * 100) / totalCents);
}
