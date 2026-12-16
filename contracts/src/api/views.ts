import { z } from "zod";
import { Access, PersonStatus } from "../organisation-model.js";
import {
  BillId,
  DocumentId,
  DuplicateId,
  Email,
  EntityId,
  Iban,
  IsoDate,
  IsoDateTime,
  IsoMonth,
  MaskedIban,
  Money,
  MovementId,
  PairId,
  PersonId,
  SignedFileLink,
  SupplierId,
} from "../primitives.js";
import { BillStage, BillWarning, DocumentSource, OpenItemState, ReadMoney } from "../stores.js";

/** Small references every screen uses. */
export const EntityRef = z.object({ id: EntityId, name: z.string() }).strict();
export type EntityRef = z.infer<typeof EntityRef>;
export const PersonRef = z.object({ id: PersonId, name: z.string(), initials: z.string().max(3) }).strict();
export type PersonRef = z.infer<typeof PersonRef>;

export const SupplierRef = z.object({ id: SupplierId.nullable(), name: z.string() }).strict();
export type SupplierRef = z.infer<typeof SupplierRef>;

/** An account as a screen shows it: 'BNP 2204', 'BE12 •••• 2204'. */
export const AccountRef = z
  .object({ label: z.string(), maskedIban: MaskedIban, bankName: z.string() })
  .strict();

/**
 * SHARED NUMBER 1, "waiting": count and sum of the open work (docs/CONTRACT.md "## Shared numbers").
 * The same definition feeds To do ("Waiting on you"), the entity summary and each Group row.
 */
export const WaitingSummary = z
  .object({
    count: z.number().int().min(0),
    total: Money,
    lateCount: z.number().int().min(0).describe("Open items in state 'late' among them."),
    oldestPaidOn: IsoDate.nullable().describe("Payment date of the oldest open document item."),
    leftOutCount: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe("Items in another currency with no ECB rate on or before their date: counted, left out of total (docs/CORE-SEAMS-V2.md, a foreign bill). Absent when none."),
  })
  .strict();
export type WaitingSummary = z.infer<typeof WaitingSummary>;

/** SHARED NUMBER 2, "matched share" of one month (docs/CONTRACT.md "## Shared numbers"). */
export const MatchedShare = z
  .object({
    month: IsoMonth,
    matched: z.number().int().min(0),
    total: z.number().int().min(0),
    percent: z.number().int().min(0).max(100).nullable().describe("round-half-up(100 × matched / total); null when total is 0."),
  })
  .strict();
export type MatchedShare = z.infer<typeof MatchedShare>;

export const ChaseView = z
  .object({
    state: OpenItemState,
    daysSincePayment: z.number().int().min(0),
    handOverOn: IsoDate.nullable().describe("The day it goes to the finance lead."),
    daysLeftBeforeHandOver: z.number().int().nullable(),
    handOverTo: PersonRef.nullable(),
    askedDate: IsoDate.nullable(),
    remindersSent: z.number().int().min(0),
  })
  .strict();
export type ChaseView = z.infer<typeof ChaseView>;

/** The four details compared between a document and its payment (R-009). Exactly four, by type. */
function compared<T extends z.ZodType>(value: T) {
  return z.object({ onDocument: value.nullable(), onPayment: value.nullable(), equal: z.boolean() }).strict();
}
export const DocumentCheck = z
  .object({
    verdict: z.enum(["match", "differs", "unreadable"]).describe("match only when all four details are equal."),
    equalCount: z.number().int().min(0).max(4),
    differs: z.array(z.enum(["supplier", "total", "date", "reference"])),
    details: z
      .object({
        supplier: compared(z.string()),
        // the read total may be in another currency (ReadMoney); the payment's amount is the movement's Money
        total: z.object({ onDocument: ReadMoney.nullable(), onPayment: Money.nullable(), equal: z.boolean() }).strict(),
        date: compared(IsoDate),
        reference: compared(z.string()),
      })
      .strict(),
  })
  .strict();
export type DocumentCheck = z.infer<typeof DocumentCheck>;

export const DocumentView = z
  .object({
    id: DocumentId,
    source: DocumentSource,
    file: SignedFileLink,
    supplier: z.string().nullable(),
    invoiceNumber: z.string().nullable(),
    total: ReadMoney.nullable(),
    date: IsoDate.nullable(),
    reference: z.string().nullable(),
    addedBy: PersonRef.nullable(),
  })
  .strict();
export type DocumentView = z.infer<typeof DocumentView>;

/** One row of To do. Kinds are closed: a new kind is a build error in every switch. */
const TodoBase = { entity: EntityRef, supplier: SupplierRef, amount: Money };
/**
 * A foreign bill's own amount beside its euro value (docs/CORE-SEAMS-V2.md "A foreign bill in To do"): exactly the
 * shape of BillsApi.BillRow.original (svc-bills-intake), the bill's own amount and currency and the date of the ECB
 * rate that converted it (null when none did). Additive: a version 1 client that does not know it keeps decoding.
 */
export const TodoBillOriginal = z
  .object({
    amount: z.object({ cents: z.number().int().min(0), currency: z.string().regex(/^[A-Z]{3}$/) }).strict(),
    rateDate: IsoDate.nullable(),
  })
  .strict();
export type TodoBillOriginal = z.infer<typeof TodoBillOriginal>;

export const TodoItem = z.discriminatedUnion("kind", [
  z
    .object({
      ...TodoBase,
      kind: z.literal("document"),
      movementId: MovementId,
      paidOn: IsoDate,
      state: z.enum(["waiting", "late", "handed_over", "reason_pending"]),
      daysSincePayment: z.number().int().min(0),
      daysLeftBeforeHandOver: z.number().int().nullable(),
    })
    .strict(),
  z
    .object({
      ...TodoBase,
      kind: z.literal("bill"),
      billId: BillId,
      dueOn: IsoDate,
      stage: BillStage,
      step: z.union([z.literal(1), z.literal(2)]),
      stepsTotal: z.union([z.literal(1), z.literal(2)]),
      daysToDue: z.number().int(),
      warnings: z.array(BillWarning),
      original: TodoBillOriginal.optional().describe("A foreign bill's own amount; `amount` is its euro value at the ECB rate of its date."),
    })
    .strict(),
  z
    .object({
      ...TodoBase,
      kind: z.literal("paid_twice"),
      duplicateId: DuplicateId,
      secondPaidOn: IsoDate,
      sharedFields: z.array(z.enum(["supplier", "amount", "reference", "iban"])),
    })
    .strict(),
  z
    .object({
      ...TodoBase,
      kind: z.literal("pair"),
      pairId: PairId.describe("The first pair of the first candidate; Payment shows them all."),
      movementId: MovementId,
      paidOn: IsoDate,
      rule: z.string(),
      candidateCount: z
        .number()
        .int()
        .min(1)
        .describe("Candidates tramp found for this ONE movement (a group of documents is one candidate). The row is counted once."),
    })
    .strict(),
]);
export type TodoItem = z.infer<typeof TodoItem>;

/**
 * One candidate of an uncertain movement: one document, or a group of two or three documents that together make
 * the amount (pairs sharing a candidateGroup). Confirm or reject acts on all its pairs at once.
 */
export const Candidate = z
  .object({
    pairIds: z.array(PairId).min(1).max(3),
    rule: z.string(),
    documents: z.array(DocumentView).min(1).max(3),
  })
  .strict()
  .refine((c) => c.pairIds.length === c.documents.length, { message: "one pair per document of the candidate" });
export type Candidate = z.infer<typeof Candidate>;
export type TodoKind = TodoItem["kind"];
export const TODO_KINDS: readonly TodoKind[] = ["document", "bill", "paid_twice", "pair"];

export const PersonView = z
  .object({
    id: PersonId,
    name: z.string(),
    initials: z.string().max(3),
    email: Email,
    status: PersonStatus,
    access: Access,
    jobTitle: z.string().nullable(),
  })
  .strict();
export type PersonView = z.infer<typeof PersonView>;

export const PaymentPreview = z
  .object({
    from: z.object({ entityName: z.string(), account: AccountRef }).strict(),
    to: z.object({ supplierName: z.string(), iban: Iban }).strict(),
    reference: z.string(),
    amount: Money,
    balanceAfter: Money.nullable().describe("null when the bank balance is unknown (no bank feed)."),
  })
  .strict();
export type PaymentPreview = z.infer<typeof PaymentPreview>;

export const ConnectionView = z
  .object({
    id: z.string(),
    kind: z.enum(["bank", "mailbox"]),
    provider: z.enum(["belfius", "bnp_paribas_fortis", "kbc", "ing", "gmail", "outlook"]),
    state: z.enum(["connected", "ends_soon", "expired", "not_connected", "not_available"]),
    label: z.string(),
    accessEndsOn: IsoDate.nullable(),
    daysLeft: z.number().int().nullable(),
    daysTotal: z.number().int().nullable().describe("90 for a bank consent."),
    lastReadAt: IsoDateTime.nullable(),
    invoicesFoundThisMonth: z.number().int().min(0).nullable(),
    weeklyFound: z.array(z.number().int().min(0)).nullable().describe("Mailbox: invoices found per week of the month."),
  })
  .strict();
export type ConnectionView = z.infer<typeof ConnectionView>;
