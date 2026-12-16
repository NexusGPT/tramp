import { randomBody } from "../../../core/ids.js";

/**
 * The named constants of docs/spec/approvals.md section 7 this part uses, each with its source. A number lives here
 * once; every other file imports it.
 */
/** Rule 7 "several": the count of approvals a step may require (source row 8). */
export const SEVERAL_MIN = 2;
export const SEVERAL_MAX = 99;
/** Bulk approve takes at most this many rows `[proposed]`. */
export const BULK_APPROVE_MAX = 50;
/** A subject's after-commit step is tried at most this many times by the job before it is left to a person `[proposed]`. */
export const AFTER_COMMIT_MAX_ATTEMPTS = 10;
/** A runner's claim on an after-commit step counts as live this long; a claim a stopped process left is taken again after it `[proposed]`. */
export const AFTER_COMMIT_LEASE_MINUTES = 10;
/** Reminders and escalation of a waiting task, defaults of approval_settings `[proposed]`. */
export const REMIND_EVERY_DAYS = 2;
export const ESCALATE_AFTER_DAYS = 5;
/** A manual reminder of the same task waits at least this long `[proposed]`. */
export const MANUAL_REMIND_MIN_HOURS = 24;
/** Step instructions and checklist (source row 33). */
export const STEP_INSTRUCTIONS_MAX_CHARS = 1000;
export const STEP_CHECKLIST_MAX_ITEMS = 20;
/** Rule 11: the money subjects. No timeout and no AI clearance may approve their tasks. */
export const MONEY_SUBJECTS: ReadonlySet<string> = new Set(["bill", "payment_release", "pay_back", "cash_transfer", "customer_invoice"]);
/** One page of the approvals inbox. */
export const INBOX_PAGE = 100;

/** The panel's sentences (APR-54): one wording for every subject type. */
export const WORDS = {
  alone: "You approve alone",
  needsFinanceLead: "needs a second finance lead",
  needsApprover: "needs another approver",
  waived: "Not needed · no other approver",
} as const;

/** The id prefixes of the approval stores (contracts/src/v2 records, docs/DATA-MAP-V2-STORES.md). */
export const PREFIX = {
  flow: "aflw", task: "atsk", policy: "apol", version: "apv", block: "ablk", matrix: "amtx", limit: "aplm", owner: "aown",
  delegation: "dlg", reminder: "arem", group: "pgp",
} as const;
export type PrefixKey = keyof typeof PREFIX;

/** A new id of one of this part's stores: its prefix, then 20 random lowercase letters or digits (core's rule). */
export function areaId(store: PrefixKey): string {
  return `${PREFIX[store]}_${randomBody(20)}`;
}
