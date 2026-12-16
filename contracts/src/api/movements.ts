import { z } from "zod";
import { DocumentId, EntityId, Iban, IsoDate, IsoMonth, Money, MovementId, PairId, UploadedFile } from "../primitives.js";
import { NoDocumentReason, OpenItem, Pair, ReasonRecord } from "../stores.js";
import { AccountRef, Candidate, ChaseView, DocumentCheck, DocumentView, EntityRef, MatchedShare, PersonRef, SupplierRef, TodoItem } from "./views.js";

/** A movement's state as screens show it. Derived at read, never stored. */
export const MovementState = z.enum([
  "matched",
  "waiting",
  "late",
  "handed_over",
  "reason_pending",
  "no_document_needed",
  "uncertain",
  "paid_twice",
  "money_in",
]);

export const ListMovementsQuery = z
  .object({
    entityId: EntityId.optional(),
    month: IsoMonth.optional().describe("Absent = the current month."),
    state: MovementState.optional(),
  })
  .strict();

export const MovementRow = z
  .object({
    movementId: MovementId,
    entity: EntityRef,
    date: IsoDate,
    counterparty: z.string(),
    amount: Money,
    direction: z.enum(["out", "in"]),
    state: MovementState,
    matchSource: z.enum(["photo", "mailbox", "upload", "tramp"]).nullable().describe("How the document came: 'tramp' = a sure pair."),
    matchedBy: PersonRef.nullable(),
    documentLabel: z.string().nullable().describe("e.g. 'Invoice LP-4471'."),
    askedDate: IsoDate.nullable(),
    remindersSent: z.number().int().min(0),
  })
  .strict();

export const ListMovementsResponse = z
  .object({
    month: IsoMonth,
    entity: EntityRef.nullable().describe("null when the list spans every entity in scope."),
    matched: MatchedShare.describe("Shared number 2: the ring on Matched; equals To do's share for the same scope and month."),
    missingDays: z
      .array(z.object({ date: IsoDate, total: Money }).strict())
      .describe("Days of the month with a payment still missing its document (the chips)."),
    items: z.array(MovementRow).describe("Newest first."),
  })
  .strict();

export const MovementParams = z.object({ movementId: MovementId }).strict();
/** One document added to a payment: its check is read again after a reload or a push (Check the document, Compare). */
export const MovementDocumentParams = z.object({ movementId: MovementId, documentId: DocumentId }).strict();

export const MovementDetail = z
  .object({
    movementId: MovementId,
    entity: EntityRef,
    date: IsoDate,
    amount: Money,
    direction: z.enum(["out", "in"]),
    counterparty: z.string(),
    counterpartyIban: Iban.nullable(),
    reference: z.string().nullable(),
    account: AccountRef,
    state: MovementState,
    supplier: SupplierRef.extend({ email: z.email().nullable() }).nullable(),
    chase: ChaseView.nullable().describe("null when no open item exists (matched, money in, no document needed)."),
    expected: z
      .object({ supplier: z.string(), amount: Money, paidOn: IsoDate, reference: z.string().nullable(), accountLabel: z.string() })
      .strict()
      .describe("The 'expected document, no accounting value' sheet: built from the payment's own data (R-008)."),
    candidates: z
      .array(Candidate)
      .describe("The uncertain candidates waiting for the person, best first; empty when none. One movement, one open item, however many candidates."),
    matchedDocument: DocumentView.nullable(),
    reason: ReasonRecord.nullable(),
  })
  .strict();

export const AddDocumentBody = z
  .object({ source: z.enum(["photo", "upload"]), file: UploadedFile })
  .strict();
/** The check only: no pair is written here. The person then taps Match and close (match) or retakes. */
export const AddDocumentResponse = z
  .object({ document: DocumentView, check: DocumentCheck, alreadyInTramp: z.literal(true).optional().describe("The same file (same bytes) is already a document of this company: this is that document; nothing new was stored (EXT-03).") })
  .strict();

export const MatchBody = z
  .object({
    documentId: DocumentId,
    acceptDifferences: z
      .array(z.enum(["supplier", "total", "date", "reference"]))
      .describe("Compare's 'Accept and match': the details the person accepts as a document mistake. Empty for Match and close."),
  })
  .strict();
export const MatchResponse = z
  .object({
    pair: Pair.describe("state 'confirmed', confirmedBy = the person who tapped."),
    openItem: OpenItem.nullable().describe("closed, closedBy 'match'."),
    next: TodoItem.nullable().describe("The next item of To do, for 'Next: Cabinet Alpha, 19 days late'."),
  })
  .strict();

export const SetReasonBody = z
  .object({ code: NoDocumentReason, note: z.string().max(500).nullable().describe("null = no note.") })
  .strict();
export const DecideReasonBody = z.object({ decision: z.enum(["approved", "rejected"]) }).strict();
export const OpenItemResponse = z.object({ openItem: OpenItem }).strict();

export const PairParams = z.object({ pairId: PairId }).strict();
export const RejectPairResponse = z.object({ pair: Pair, openItem: OpenItem.nullable() }).strict();
