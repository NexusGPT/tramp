/** The named constants of docs/spec/bill-pay.md section 7 this part uses, each with its default `[proposed]`. */
export const BILL_FILES_PER_UPLOAD = 10;
export const BILL_FILE_MAX_BYTES = 50 * 1024 * 1024;
export const UPLOAD_LINK_MINUTES = 15;
/** Files above this go by direct upload (version 1's C19); smaller files travel in the JSON body. */
export const DIRECT_UPLOAD_FROM_BYTES = 10 * 1024 * 1024;
export const BILL_TIFF_MAX_PAGES = 50;
export const BILL_IMPORT_MAX_ROWS = 100;
export const REMIND_NEXT_APPROVER_EVERY_HOURS = 24;
/** UNUSUAL_AMOUNT_FACTOR: times the median of the supplier's last bills; yellow at 3, red at 10. */
export const UNUSUAL_AMOUNT_YELLOW = 3;
export const UNUSUAL_AMOUNT_RED = 10;
export const UNUSUAL_AMOUNT_HISTORY = 12;
/** READ_CONFIDENCE_LINE: a read field under 90% goes to the person. */
export const READ_CONFIDENCE_LINE = 90;
/** INTAKE_READ_EVERY_MINUTES for a bills address (the mailbox job of svc-intake reads it). */
export const INTAKE_READ_EVERY_MINUTES = 15;
/** approveBills: billIds at most 100. */
export const APPROVE_MAX_BILLS = 100;
/** The intake log filter "Skipped" (BILL-14). */
export const SKIPPED_OUTCOMES = ["filtered", "duplicate", "unreadable"] as const;
export const NEEDS_AI_KEY = "needs an AI key";
/** The event-log action of one read of a bill file (its checks and the fields sent to the person). */
export const READ_EVENT = "readBillFile";
/** The file types a bills address reads with the attachment filter `invoice_like`. */
export const INVOICE_LIKE = ["application/pdf", "image/jpeg", "image/png", "image/tiff", "image/heic", "application/xml", "text/xml"] as const;
