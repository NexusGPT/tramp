import type { IsoDate } from "./primitives.js";

/**
 * THE date window, written once. Used by the matching rules (domain-matching) and by the
 * four-detail document check (domain-document-check); neither holds its own copy.
 *
 * A payment belongs to a document when the payment date lies from 5 days BEFORE the document date to 60 days
 * AFTER it, both ends included (docs/CONSTANTS.md C27, C28; ported from prototype/matching `inWindow`).
 * Example: document 28 Oct, payment 29 Oct → inside (Cabinet Alpha: only its reference differs).
 */
export const WINDOW_DAYS_BEFORE = 5; // C27
export const WINDOW_DAYS_AFTER = 60; // C28

const MS_PER_DAY = 86_400_000;

/** Calendar days from `from` to `to` (both YYYY-MM-DD). Calendar dates carry no time zone, so UTC midnight is exact. */
export function daysBetween(from: IsoDate, to: IsoDate): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / MS_PER_DAY);
}

/** True when the payment date lies inside the window around the document date. */
export function paymentInWindow(paidOn: IsoDate, documentDate: IsoDate): boolean {
  const d = daysBetween(documentDate, paidOn);
  return d >= -WINDOW_DAYS_BEFORE && d <= WINDOW_DAYS_AFTER;
}

/**
 * How far back one matching run reads (C47): every movement and every document of the entity dated within the
 * last 90 days, already-paired documents included. = C28 (60, a payment up to 60 days after its document) +
 * C30 (30, the paid-twice look-back). The two paid-twice rules only see sure pairs made in the SAME run, so a
 * run over the new movements alone makes false sure pairs (domain-matching probe: mv-052, mv-068).
 */
export const MATCHING_RUN_DAYS = 90;
