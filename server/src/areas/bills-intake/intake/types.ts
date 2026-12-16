import type { Ports } from "../../../ports/index.js";
import type { Sql } from "../store.js";

/**
 * The bills handler's side of svc-intake's hand-over seam (extension.md EXT-22; `registerIntakeHandler` in
 * server/src/areas/intake/handlers.ts). These types are this part's reading of its IntakeMessage, IntakeHandlerInput
 * and IntakeHandling; intake-seam.ts registers the handler there, so the compiler checks they still fit.
 */
export interface BillFile {
  fileName: string;
  contentType: string;
  bytes: Uint8Array;
}

export interface BillMailMessage {
  messageId: string;
  from: string;
  to: readonly string[];
  cc: readonly string[];
  subject: string;
  receivedAt: string;
  inReplyTo: string | null;
  labels: readonly string[];
  /** The mailbox's own `Authentication-Results` header, or null when the source does not give it. */
  authenticationResults: string | null;
  attachments: ReadonlyArray<BillFile>;
}

export interface BillMailAddress {
  id: string;
  organisationId: string;
  /** null: a shared address (the entity is chosen, BILL-25). */
  entityId: string | null;
  purpose: string;
  address: string;
  createdBy: string;
}

export type BillMailOutcome = "drafts" | "duplicate" | "unreadable" | "filtered" | "refused_not_authenticated" | "no_attachment";

export interface BillMailHandling {
  outcome: BillMailOutcome;
  reason: string | null;
  billIds: string[];
  /** The documents made (one per file read). */
  madeIds: string[];
  skippedFiles: Array<{ name: string; why: string }> | null;
  replyState: "none" | "sent" | "waiting_tap" | null;
}

export interface BillMailInput {
  /** The transaction that also writes the email's log line. */
  sql: Sql;
  ports: Ports;
  log: (level: "info" | "warn" | "error", event: string, fields: Record<string, unknown>) => void;
  now: string;
  /** The email's log line (`intake_mail.id`): each bill made points back at it (bill.intake_mail_id). */
  intakeMailId: string;
  mail: BillMailMessage;
  address: BillMailAddress;
}

/** One read of a bill file: layer 2 (e-invoice), layer 3 (the reader engine) or none (no AI key). */
export interface BillReading {
  layer: "e_invoice" | "engine" | "none";
  engine: string | null;
  supplierName: string | null;
  number: string | null;
  issuedOn: string | null;
  dueOn: string | null;
  totalCents: number | null;
  vatCents: number | null;
  currency: string;
  iban: string | null;
  reference: string | null;
  lines: Array<{ description: string | null; amountCents: number; quantityMilli: number | null }>;
  /** 0 to 100 per field read. */
  confidence: Record<string, number>;
  /** Fields under READ_CONFIDENCE_LINE or failing a check: the person confirms or corrects each. */
  toCheck: string[];
  note: string | null;
}
