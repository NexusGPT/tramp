/**
 * The named constants of docs/spec/vendors.md section 7 ("Named constants") this part uses, each with its source.
 * A number in two files is a defect: every use reads it from here.
 */

/** A supplier form link is valid 30 days after it is sent (vendors.md SUP_LINK_DAYS, source line 30). */
export const SUP_LINK_DAYS = 30;

/** At most 1,000 rows per imported file (vendors.md SUP_IMPORT_MAX_ROWS, source line 15). */
export const SUP_IMPORT_MAX_ROWS = 1000;

/** Contract notices go 60 and 30 days before the last date to act, else the end (vendors.md SUP_REMINDER_DAYS). */
export const SUP_REMINDER_DAYS: readonly number[] = [60, 30];

/** Payment terms are 0 to 365 days (vendors.md SUP_PAYMENT_TERMS_MAX_DAYS `[proposed]`). */
export const SUP_PAYMENT_TERMS_MAX_DAYS = 365;

/** Spend shown on the list and the profile covers the last 365 days (vendors.md SUP_SPEND_WINDOWS, SUP-01). */
export const SUP_SPEND_DAYS = 365;

/** Public mail services: never added to a supplier's email_domains (vendors.md SUP_SHARED_MAIL_DOMAINS, L6). */
export const SUP_SHARED_MAIL_DOMAINS: readonly string[] = ["gmail.com", "outlook.com", "hotmail.com", "yahoo.com", "icloud.com"];

/** A contract shows `ending_soon` within 90 days of its end (vendors.md W12 tab "Renewing in 90 days"). */
export const SUP_ENDING_SOON_DAYS = 90;

/** A tap token is valid 15 minutes (notifications.md 5.12, version 1's C17 TAP_TOKEN_VALID_MINUTES). */
export const SUP_TAP_MINUTES = 15;

/** A supplier or contract file is at most 15 MB (vendors.md SUP_CONTRACT_FILE_MAX_BYTES, source line 45). */
export const SUP_CONTRACT_FILE_MAX_BYTES = 15_000_000;

/** A bulk contract upload holds at most 1,000 files (vendors.md SUP_CONTRACT_UPLOAD_MAX_FILES, source line 45). */
export const SUP_CONTRACT_UPLOAD_MAX_FILES = 1000;

/** Rows per page of the supplier and contract lists. */
export const SUP_PAGE_SIZE = 100;
