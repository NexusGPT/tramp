/**
 * The constants of the intake area that the service uses (docs/spec/extension.md section 7). Each value is the
 * spec's default; `[proposed]` there means the value may change later. A constant shared with version 1 names
 * its docs/CONSTANTS.md id.
 */

/** C19: 10 MB per capture, drop, fetched receipt or mail attachment, counted on the decoded bytes. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
/** The file types the reading port takes (contract "Reader"); HEIC is refused. */
export const UPLOAD_TYPES: readonly string[] = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
/** C24: the mailbox job runs every 60 minutes of the service clock. */
export const MAIL_SEARCH_EVERY_MINUTES = 60;
/** The first read of an intake address looks back this many days (Ramp's look-back, source line 29). */
export const MAILBOX_BACKFILL_DAYS = 7;
/** C28: the largest look-back a person may set. */
export const MAILBOX_BACKFILL_MAX_DAYS = 60;
/** At most this many fetch tasks per call. */
export const FETCH_TASKS_MAX = 20;
/** Movements older than this are never fetched. */
export const FETCH_LOOKBACK_DAYS = 30;
/** At most this many site-use days per call. */
export const SITE_USE_BATCH_MAX = 200;
/** `[proposed]`, each `[unproven]` until a real run: the merchants the extension may fetch a receipt from. */
export const FETCH_MERCHANTS: readonly string[] = ["bol.com", "amazon.com.be", "amazon.fr", "amazon.de", "uber.com"];
/** `[proposed]`: the first list of travel sites (the admin edits it once travel rules exist). */
export const TRAVEL_SITES: readonly string[] = ["brusselsairlines.com", "sncb.be", "eurostar.com", "booking.com"];
/** The purposes of an intake address (extension.md section 5, `intake_address.purpose`). */
export const PURPOSES = ["bills", "receipts", "pay_backs", "contracts", "bookings", "invoices"] as const;
export type Purpose = (typeof PURPOSES)[number];
/** How an address reaches the connected mailbox (section 7, the five ways). */
export const ROUTES = ["alias", "plus_address", "shared_mailbox", "label", "subject_tag"] as const;
export type Route = (typeof ROUTES)[number];
/** The two purposes that take mail only from a person of the organisation whose mail passed DMARC or SPF. */
export const SENDER_CHECKED: readonly Purpose[] = ["receipts", "pay_backs"];
/** Where W1 names each purpose. */
export const PURPOSE_WORD: Readonly<Record<Purpose, string>> = {
  bills: "Bills",
  receipts: "Receipts",
  pay_backs: "Pay-backs",
  contracts: "Contracts",
  bookings: "Bookings",
  invoices: "Invoices",
};
