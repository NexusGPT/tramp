import type { IsoDate, IsoDateTime } from "@tramp/contracts";
import type { Described } from "./connectors.js";

export interface MailAttachment {
  fileName: string;
  contentType: string;
  bytes: Uint8Array;
}
export interface FoundMail {
  messageId: string;
  from: string;
  subject: string;
  receivedAt: IsoDateTime;
  attachments: MailAttachment[];
  /** extension.md section 6: the recipients, labels or folders, the mail it answers and the mailbox's own sender check. */
  to?: string[];
  cc?: string[];
  labels?: string[];
  inReplyTo?: string | null;
  authenticationResults?: string | null;
}
/** A mail read by intake address: every field of extension.md section 6 is present ([] or null when the mailbox has none). */
export type AddressedMail = FoundMail & { to: string[]; cc: string[]; labels: string[]; inReplyTo: string | null; authenticationResults: string | null };
/** How an intake address reaches its mailbox (extension.md section 7, the five ways). */
export type IntakeRoute = "alias" | "plus_address" | "shared_mailbox" | "label" | "subject_tag";
/** For alias, plus_address and shared_mailbox `value` is the address; for label the label; for subject_tag the word. */
export interface ListByAddressInput {
  mailbox: string;
  route: IntakeRoute;
  value: string;
  since: IsoDate;
}
export interface OutgoingMail {
  from: string;
  to: string;
  /** Copies to these addresses (one message, never one per address). */
  cc?: string[];
  subject: string;
  body: string;
  attachments: MailAttachment[];
}
/** Supplier mail. The default adapter is a SINK: it stores each message and sends nothing. */
export interface MailPort extends Described {
  searchBySupplierDomain(input: { mailbox: string; domain: string; since: IsoDate }): Promise<FoundMail[]>;
  /** The mail of one mailbox that reached one intake address since a day (read only). */
  listByAddress(input: ListByAddressInput): Promise<AddressedMail[]>;
  send(input: OutgoingMail): Promise<{ messageId: string }>;
  /** The sink's stored messages (tests read them; `cc` only on a message that had one); a live adapter returns []. */
  sent(): Promise<Array<{ from: string; to: string; cc?: string[]; subject: string; at: IsoDateTime }>>;
}
