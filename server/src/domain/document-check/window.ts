/**
 * The date window of the four-detail check (docs/CONSTANTS.md C27, C28; C34 "date inside C27/C28").
 * Written ONCE, in contracts/src/date-window.ts, shared with the matching rules:
 * the payment may be from 5 days before to 60 days after the document date, both ends included.
 */
export { WINDOW_DAYS_AFTER, WINDOW_DAYS_BEFORE, daysBetween, paymentInWindow } from "@tramp/contracts";
