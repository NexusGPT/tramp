import type { V2 } from "@tramp/contracts";
import type { Ports } from "../../ports/index.js";
import type { Purpose } from "./constants.js";
import type { IntakeMessage } from "./domain/address.js";
import type { Sql } from "./store.js";

/**
 * The hand-over seam (extension.md EXT-22: "hands each to its purpose's handler in its own area"). This area owns the
 * address, the reading and the one log line per email; what an email MAKES belongs to the purpose's area: bills to
 * bill-pay (BILL-01), receipts to expenses (EXP-06), pay-backs to reimbursements (PAY-02), contracts to vendors
 * (SUP-37), bookings to travel (TRV-02), invoices to receivables (INV-12). Each owning part registers its handler
 * once (registerIntakeHandler); a purpose with no handler is not read yet, so its mail waits, unlogged, for it.
 */
export type IntakeOutcome = V2.IntakeMail["outcome"];

export interface IntakeHandling {
  outcome: IntakeOutcome;
  /** Shown in the intake list, e.g. "reminder of EB-2026-1187, not a new bill". */
  reason: string | null;
  billIds: string[];
  /** Documents, pay-backs, contracts made from the email. */
  madeIds: string[];
  skippedFiles: Array<{ name: string; why: string }> | null;
  replyState: "none" | "sent" | "waiting_tap" | null;
}

export interface IntakeHandlerInput {
  /** The transaction that also writes this email's log line: what the handler writes commits with it, or not at all. */
  sql: Sql;
  ports: Ports;
  log: (level: "info" | "warn" | "error", event: string, fields: Record<string, unknown>) => void;
  now: string;
  /** The log line of this email (`intake_mail.id`), for the records it makes to point back at. */
  intakeMailId: string;
  mail: IntakeMessage;
  address: { id: string; organisationId: string; entityId: string | null; purpose: Purpose; address: string; createdBy: string };
}

/** What the email made, or null: "not handled now" (nothing is written; the next run reads the email again). */
export type IntakeHandler = (input: IntakeHandlerInput) => Promise<IntakeHandling | null>;

const registered = new Map<Purpose, IntakeHandler>();
const fallbacks = new Map<Purpose, IntakeHandler>();

/** The owning area's handler of one purpose. A second registration of a purpose is refused. */
export function registerIntakeHandler(purpose: Purpose, handler: IntakeHandler): () => void {
  if (registered.has(purpose)) throw new Error(`an intake handler for '${purpose}' is already registered`);
  registered.set(purpose, handler);
  return () => {
    if (registered.get(purpose) === handler) registered.delete(purpose);
  };
}

/** This area's own fallback for a purpose whose owner has not landed (bills: version 1's add-bill path). */
export function setFallbackHandler(purpose: Purpose, handler: IntakeHandler): void {
  fallbacks.set(purpose, handler);
}

export function intakeHandlerOf(purpose: Purpose): IntakeHandler | null {
  return registered.get(purpose) ?? fallbacks.get(purpose) ?? null;
}
