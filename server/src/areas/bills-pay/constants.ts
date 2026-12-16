/**
 * The named constants of the bill-pay part (docs/spec/bill-pay.md section 7). Each says where its figure comes from.
 */

/** Orders one payment run holds (bill-pay.md section 7 RUN_MAX_ORDERS: Ramp's batch limit; the bank's lower limit wins). */
export const RUN_MAX_ORDERS = 500;

/** Business days a SEPA transfer takes to arrive; SEPA Instant takes 0 (section 7 SEPA_ARRIVAL_BUSINESS_DAYS). */
export const SEPA_ARRIVAL_BUSINESS_DAYS = 1;

/** Minutes a remittance PDF link stays open (the version 1 file links use the same short life). */
export const REMITTANCE_LINK_SECONDS = 15 * 60;

/** Lines of the outside-payments CSV of the fee form, at most (section 7 CREDIT_IMPORT_MAX's line cap, reused). */
export const OUTSIDE_PAYMENTS_MAX_LINES = 5_000;

/**
 * The approval subject of a payment release (approvals.md rows 1 and 2, bill-pay.md lines 146 and 393; the lead's
 * ruling of 15 Dec). Its subject id is the payment order's po_ id. The approvals flow state "approved" releases.
 */
export const RELEASE_SUBJECT = "payment_release";

/** Order states in which an order still counts against its bill's amount to pay (section 5, registry part 4). */
export const LIVE_ORDER_STATES: readonly string[] = ["draft", "prepared", "handed_to_bank_app", "seen_on_bank"];

/**
 * How long svc-approvals' after-commit step of a release waits for a connection of the service's pool. Its runner
 * holds one connection while the step runs; with the pool full of such runners the step would wait for ever (the
 * reader's risk 4): past this wait it fails, svc-approvals keeps the decision and its job runs the step again.
 */
export const RELEASE_CONNECT_WAIT_MS = 5_000;
/** The event_log action naming the decision whose after-commit step sends a released order (its decision key). */
export const RELEASE_SENT_ACTION = "bills-pay.release_sent";

/** Order states a person may still cancel: nothing has reached the bank yet. */
export const CANCELLABLE_STATES: readonly string[] = ["draft", "prepared"];

/** Order states a retry may replace (BILL-67). */
export const RETRYABLE_STATES: readonly string[] = ["failed", "refused_by_bank"];

/** Days before its payment date a series bill is made (bill-pay.md section 7 SERIES_CREATE_DAYS_BEFORE: Ramp's 10 days). */
export const SERIES_CREATE_DAYS_BEFORE = 10;
