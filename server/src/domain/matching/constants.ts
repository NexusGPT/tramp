import { WINDOW_DAYS_AFTER, WINDOW_DAYS_BEFORE } from "@tramp/contracts";

/**
 * Every number or threshold used by the matching rules, ported unchanged from
 * prototype/matching/constants.js. Rows C27 to C33 of docs/CONSTANTS.md hold the value and what it depends on.
 * The date window (C27, C28) is written once in contracts/src/date-window.ts, shared with the document check.
 */
export const MATCHING = {
  /** C27 · Days before the document date from which a payment still counts as belonging to it. */
  WINDOW_DAYS_BEFORE,
  /** C28 · Days after the document date up to which a payment still counts as belonging to it. */
  WINDOW_DAYS_AFTER,
  /** C29 · Largest amount difference, in cents, still treated as "uncertain by amount" (€1.00). */
  AMOUNT_TOLERANCE_CENTS: 100,
  /** C30 · Days within which a repeat of an earlier sure payment counts as paid twice. */
  PAID_TWICE_WINDOW_DAYS: 30,
  /** C31 · Largest number of documents that may add up to one movement (group). */
  GROUP_MAX_DOCS: 3,
  /** C31 · Smallest number of documents that may add up to one movement (group). */
  GROUP_MIN_DOCS: 2,
  /** C32 · Smallest share of common name words (0 to 1) for two names to count as similar. */
  NAME_SIMILARITY_MIN: 0.5,
  /** C33 · Company suffix words removed from names before they are compared. */
  COMPANY_SUFFIXES: ["bv", "bvba", "srl", "sprl", "sa", "nv", "sas", "gmbh", "ltd", "vzw", "asbl", "cv", "scrl"] as readonly string[],
  /** Milliseconds in one day, used to turn date differences into days (fixed by the calendar). */
  MS_PER_DAY: 86_400_000,
} as const;
