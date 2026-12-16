import { z } from "zod";
import { Access, PersonStatus } from "./organisation-model.js";
import { CURRENCY_LIST } from "./currency-units.js";
import {
  ApprovalId,
  BillId,
  Cents,
  ConnectionId,
  DocumentId,
  DuplicateId,
  Email,
  EntityId,
  EventLogId,
  Iban,
  IsoDate,
  IsoDateTime,
  Money,
  MovementId,
  OpenItemId,
  OrganisationId,
  PairId,
  PaymentOrderId,
  PersonId,
  RequestId,
  SupplierId,
} from "./primitives.js";

/**
 * The 15 stores of docs/DATA-MAP.md, one schema each. These are the canonical record shapes.
 * Table name = the store name in snake_case (singular); column name = the field name in snake_case
 * (docs/CONTRACT.md "## Stores and columns"). The data map's "centre" is `entityId` everywhere.
 */

// ---------- 1. organisation ----------
export const Organisation = z
  .object({
    id: OrganisationId,
    name: z.string().min(1).max(120),
    hasSubsidiaries: z.boolean(),
    entityWordSingular: z.string().min(1).max(40).describe("e.g. 'Centre'; default 'Company'."),
    entityWordPlural: z.string().min(1).max(40).describe("e.g. 'Centres'; default 'Companies'."),
    createdAt: IsoDateTime,
  })
  .strict();
export type Organisation = z.infer<typeof Organisation>;

// ---------- 2. entity ----------
export const BankAccount = z
  .object({
    iban: Iban,
    bank: z.enum(["belfius", "bnp_paribas_fortis", "kbc", "ing", "other"]),
    label: z.string().min(1).describe("How screens name the account, e.g. 'BNP 2204'."),
  })
  .strict();
export type BankAccount = z.infer<typeof BankAccount>;

/**
 * The language of the "expected document" sheet an entity sends its suppliers (Belgian suppliers read French
 * or Dutch). One language per entity, default French. TOTAL: the sheet's text table is
 * keyed by this enum, so a new language is a build error until its text exists.
 */
export const SheetLanguage = z.enum(["fr", "nl", "en"]);
export type SheetLanguage = z.infer<typeof SheetLanguage>;
export const DEFAULT_SHEET_LANGUAGE: SheetLanguage = "fr";

export const Entity = z
  .object({
    id: EntityId,
    organisationId: OrganisationId,
    name: z.string().min(1).max(120),
    mailbox: Email.nullable().describe("The entity's mailbox, the From of every supplier request."),
    bankAccounts: z.array(BankAccount),
    approvalThreshold: Money.describe("Bills at or above this total also need the finance lead (default €500.00)."),
    chaseRemindEveryDays: z.number().int().min(1).max(60),
    chaseHandOverAfterDays: z.number().int().min(1).max(120),
    sheetLanguage: SheetLanguage.default(DEFAULT_SHEET_LANGUAGE).describe(
      "Language of the expected-document sheet sent to this entity's suppliers. A row written before it existed reads 'fr'.",
    ),
    createdAt: IsoDateTime,
  })
  .strict();
export type Entity = z.infer<typeof Entity>;

// ---------- 3. person ----------
export const Person = z
  .object({
    id: PersonId,
    organisationId: OrganisationId,
    name: z.string().min(1).max(120),
    email: Email,
    status: PersonStatus,
    access: Access.describe("Role and scope. Stored as person.role, person.whole_organisation and the person_entity link table."),
    jobTitle: z.string().max(80).nullable().describe("Shown under the name, e.g. 'Centre manager'."),
    createdAt: IsoDateTime,
  })
  .strict();
export type Person = z.infer<typeof Person>;

// ---------- 4. connection ----------
export const ConnectionKind = z.enum(["bank", "mailbox"]);
export const ConnectionProvider = z.enum(["belfius", "bnp_paribas_fortis", "kbc", "ing", "gmail", "outlook"]);
export const ConnectionState = z
  .enum(["connected", "ends_soon", "expired", "not_connected", "not_available"])
  .describe("not_available: this copy runs without a Nexus account (photos and files only).");
export const Connection = z
  .object({
    id: ConnectionId,
    entityId: EntityId,
    kind: ConnectionKind,
    provider: ConnectionProvider,
    state: ConnectionState,
    accessEndsOn: IsoDate.nullable().describe("Bank links: the day the bank's consent ends (90 days)."),
    lastReadAt: IsoDateTime.nullable(),
    label: z.string().describe("e.g. 'BE68 •••• 5530' for a bank link, 'lumen@' for a mailbox."),
    nexusCredentialId: z
      .string()
      .min(1)
      .max(200)
      .nullable()
      .default(null)
      .describe(
        "The platform credential that serves THIS link: each mailbox and each bank link keeps its own. null = none: every live call on the link refuses. " +
          "Never replaced by another credential of the organisation (an unnamed platform call runs on the organisation's FIRST credential, which may be somebody else's mailbox). " +
          "A row written before the field existed reads null.",
      ),
    sharedMailboxUserId: z
      .string()
      .min(1)
      .nullable()
      .default(null)
      .describe("Outlook shared mailbox: its owner's user id or address; null = the connected person's own mailbox, and always null for a bank link."),
    bankAccountIban: Iban.nullable()
      .default(null)
      .describe("Bank link: the account it reads and pays from (one link per account); always null for a mailbox."),
  })
  .strict();
export type Connection = z.infer<typeof Connection>;

// ---------- 5. movement ----------
export const Movement = z
  .object({
    id: MovementId,
    entityId: EntityId,
    bankAccountIban: Iban,
    date: IsoDate.describe("Booking date of the bank movement."),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable(),
    direction: z.enum(["out", "in"]).describe("out = money left the entity's account."),
    amount: Money.describe("Always positive; the direction says which way."),
    counterparty: z.string().min(1).describe("Name of the other side as the bank reports it."),
    counterpartyIban: Iban.nullable(),
    reference: z
      .string()
      .nullable()
      .describe("The reference as the bank shows it, one string for screens: the structured reference (+++090/1122/33417+++) or the free text."),
    bankId: z.string().min(1).describe("The bank's own id of the movement; unique per account."),
    // The matching rules need the parts apart (domain-matching). null = the bank gave none; ABSENT = the writer does
    // not read it yet (a row before 0002, an adapter not yet updated): read absent as null. Optional, not defaulted,
    // so a parse never adds keys: a writer's value round-trips unchanged (adapter-bank BANK-010 relies on it).
    structuredReference: z
      .string()
      .regex(/^\d{12}$/)
      .nullable()
      .optional()
      .describe("Belgian structured reference, its 12 digits only: +++090/1122/33417+++ is '090112233417'."),
    freeText: z.string().min(1).nullable().optional().describe("The payer's free (unstructured) text."),
    bankTransactionCode: z
      .string()
      .min(1)
      .nullable()
      .optional()
      .describe("The bank's transaction code (ISO 20022 domain-family-subfamily, e.g. 'PMNT-CCRD-OTHR'); the bank-fee rule reads it."),
    executionDate: IsoDate.nullable()
      .optional()
      .describe("The day the payment was executed; the matching rules' payment date when known, else `date`."),
  })
  .strict();
export type Movement = z.infer<typeof Movement>;

// ---------- 6. document ----------
/** Where a document or bill came from: the database list (0004 document_source_check, bill_source_check). Version 1 screens show photo, mailbox and upload by name; any other source reads as its label. */
export const DocumentSource = z.enum(["photo", "mailbox", "upload", "email_forward", "slack", "teams", "extension", "camera_roll", "declaration", "structured_file", "receipt_fetch", "desktop", "portal"]);
/**
 * The total read on a document: whole minor units in ANY of tramp's currencies (docs/spec/multi-entity.md 5.1 and
 * 5.6: a supplier invoice may be in dollars). The read amounts take it (total and VAT); every other version 1 Money
 * stays EUR.
 * A read total in another currency than its payment is never equal to it by conversion (rule 8, ENT-23).
 */
export const ReadMoney = z
  .object({
    cents: Cents.describe("Whole minor units of the currency (EUR cents, JPY yen)."),
    currency: z.enum(CURRENCY_LIST).describe("ISO 4217 code from tramp's currency list (EUR plus the ECB's)."),
  })
  .strict()
  .describe("An amount read on a document: minor units in one of tramp's currencies.");
export type ReadMoney = z.infer<typeof ReadMoney>;

export const ReadValues = z
  .object({
    supplier: z.string().nullable(),
    invoiceNumber: z.string().nullable(),
    total: ReadMoney.nullable(),
    vat: ReadMoney.nullable(),
    date: IsoDate.nullable(),
    dueOn: IsoDate.nullable(),
    reference: z.string().nullable(),
    iban: Iban.nullable(),
    confidence: z
      .object({
        supplier: z.number().min(0).max(1),
        total: z.number().min(0).max(1),
        date: z.number().min(0).max(1),
        reference: z.number().min(0).max(1),
      })
      .strict(),
  })
  .strict()
  .describe("What the reading connector read on a document or bill (R-003).");
export type ReadValues = z.infer<typeof ReadValues>;

export const Document = z
  .object({
    id: DocumentId,
    entityId: EntityId,
    fileKey: z.string().min(1).describe("Key in file storage (adapter-files)."),
    fileName: z.string().min(1),
    contentType: z.string().min(1),
    source: DocumentSource,
    read: ReadValues.nullable().describe("null while the reader has not answered."),
    createdBy: PersonId.nullable().describe("null when found in the mailbox."),
    createdAt: IsoDateTime,
  })
  .strict();
export type Document = z.infer<typeof Document>;

// ---------- 7. pair ----------
/**
 * Pairs that carry the same candidateGroup are ONE candidate: two or three documents that together make the
 * movement's amount (matching's group rule). null = a candidate of one document. A person confirms or rejects a
 * whole group at once. Several uncertain candidates for one movement are counted ONCE in Waiting (shared number 1).
 */
export const CandidateGroup = z
  .string()
  .regex(/^grp_[0-9a-z]{6,40}$/)
  .describe("Groups the pairs that form one candidate of several documents.");
const PairBase = {
  id: PairId,
  movementId: MovementId,
  documentId: DocumentId,
  rule: z.string().min(1).describe("The rule that paired them, in words (the matching prototype's rule sentences)."),
  candidateGroup: CandidateGroup.nullable().default(null),
  createdAt: IsoDateTime,
};
/**
 * A pair is sure (decided by tramp), uncertain (waits for the person), confirmed (by a person) or rejected.
 * confirmedBy exists exactly when a person confirmed: the type makes 'confirmed with nobody' unbuildable.
 */
export const Pair = z.discriminatedUnion("state", [
  z.object({ ...PairBase, state: z.literal("sure"), confirmedBy: z.null(), confirmedAt: z.null() }).strict(),
  z.object({ ...PairBase, state: z.literal("uncertain"), confirmedBy: z.null(), confirmedAt: z.null() }).strict(),
  z.object({ ...PairBase, state: z.literal("confirmed"), confirmedBy: PersonId, confirmedAt: IsoDateTime }).strict(),
  z.object({ ...PairBase, state: z.literal("rejected"), confirmedBy: PersonId, confirmedAt: IsoDateTime }).strict(),
]);
export type Pair = z.infer<typeof Pair>;

// ---------- 8. open item ----------
export const OpenItemState = z
  .enum(["waiting", "late", "handed_over", "reason_pending", "closed"])
  .describe("waiting/late: the person must act · handed_over: passed to the finance lead · reason_pending: a reason waits for approval · closed.");
export type OpenItemState = z.infer<typeof OpenItemState>;
export const NoDocumentReason = z.enum(["no_document_exists", "lost", "bank_fee", "own_transfer", "other"]);
export const ReasonRecord = z
  .object({
    code: NoDocumentReason,
    note: z.string().max(500).nullable(),
    setBy: PersonId.nullable().describe("null = set by tramp's own rules (bank fee, transfer between own accounts)."),
    setAt: IsoDateTime,
    decision: z.enum(["approved", "rejected"]).nullable(),
    decidedBy: PersonId.nullable(),
    decidedAt: IsoDateTime.nullable(),
  })
  .strict();
export const OpenItem = z
  .object({
    id: OpenItemId,
    entityId: EntityId,
    movementId: MovementId,
    state: OpenItemState,
    openedOn: IsoDate,
    askedDate: IsoDate.nullable().describe("Last day a supplier request was sent for it."),
    remindersSent: z.number().int().min(0),
    lastRemindedOn: IsoDate.nullable(),
    handedOverOn: IsoDate.nullable(),
    reason: ReasonRecord.nullable(),
    closedAt: IsoDateTime.nullable(),
    closedBy: z.enum(["match", "reason"]).nullable(),
  })
  .strict();
export type OpenItem = z.infer<typeof OpenItem>;

// ---------- 9. request ----------
export const SupplierRequest = z
  .object({
    id: RequestId,
    openItemId: OpenItemId,
    supplierEmail: Email,
    fromMailbox: Email,
    subject: z.string().min(1),
    body: z.string().min(1),
    attachmentFileKey: z.string().min(1).describe("The expected-document PDF."),
    sentBy: PersonId.describe("Always a person: no supplier email leaves without the person's tap."),
    sentAt: IsoDateTime,
  })
  .strict();
export type SupplierRequest = z.infer<typeof SupplierRequest>;

// ---------- 10. duplicate ----------
export const DuplicateVerdict = z.enum(["double_payment", "two_purchases"]);
export const Duplicate = z
  .object({
    id: DuplicateId,
    entityId: EntityId,
    firstMovementId: MovementId,
    secondMovementId: MovementId,
    sharedFields: z.array(z.enum(["supplier", "amount", "reference", "iban"])).min(2),
    verdict: DuplicateVerdict.nullable(),
    refundToAsk: z.boolean().describe("true only after verdict double_payment."),
    decidedBy: PersonId.nullable(),
    decidedAt: IsoDateTime.nullable(),
  })
  .strict();
export type Duplicate = z.infer<typeof Duplicate>;

// ---------- 11. supplier ----------
export const Supplier = z
  .object({
    id: SupplierId,
    organisationId: OrganisationId,
    name: z.string().min(1),
    email: Email.nullable().describe("Where supplier requests go, e.g. invoices@garagenordique.test."),
    emailDomains: z.array(z.string().min(3)),
    knownIbans: z.array(Iban).describe("Accounts paid before; a bill to another account carries the warning."),
  })
  .strict();
export type Supplier = z.infer<typeof Supplier>;

// ---------- 12. bill ----------
export const BillStage = z
  .enum(["to_check", "to_approve", "to_pay", "paid", "rejected"])
  .describe("to_check: values read, a person checks them · to_approve · to_pay: all approvals given · paid: its bank movement arrived · rejected.");
export type BillStage = z.infer<typeof BillStage>;
export const Bill = z
  .object({
    id: BillId,
    entityId: EntityId,
    supplierId: SupplierId,
    number: z.string().min(1),
    total: Money,
    vat: Money.nullable(),
    issuedOn: IsoDate.nullable(),
    dueOn: IsoDate,
    iban: Iban.describe("The bank account printed on the bill."),
    reference: z.string().nullable(),
    fileKey: z.string().min(1),
    source: DocumentSource,
    stage: BillStage,
    createdBy: PersonId.nullable().describe("The person who added it; null when found in the mailbox. That person never approves it (except in lone mode)."),
    createdAt: IsoDateTime,
  })
  .strict();
export type Bill = z.infer<typeof Bill>;

// ---------- 13. approval ----------
export const BillWarning = z
  .enum(["new_bank_account", "repeated_bill"])
  .describe("new_bank_account: the bill's IBAN is not among the supplier's known accounts · repeated_bill: same supplier, number and total as an earlier bill.");
export type BillWarning = z.infer<typeof BillWarning>;
export const Approval = z
  .object({
    id: ApprovalId,
    billId: BillId,
    personId: PersonId,
    step: z.union([z.literal(1), z.literal(2)]),
    verdict: z.enum(["approved", "rejected"]),
    reason: z.string().max(500).nullable().describe("Required when verdict is rejected."),
    warningsShown: z.array(BillWarning).describe("The warnings on screen when this approval was given."),
    at: IsoDateTime,
    reset: z.boolean().describe("true once a change of bank account, supplier or total voided it."),
  })
  .strict();
export type Approval = z.infer<typeof Approval>;

// ---------- 14. payment order ----------
export const PaymentOrderState = z.enum(["draft", "prepared", "handed_to_bank_app", "seen_on_bank", "refused_by_bank", "failed", "cancelled"]);
/**
 * One design for bills, pay-backs and cash (docs/CORE-SEAMS-V2.md, wave 2b ruling; migration 0004). The fields after
 * createdAt are optional so an answer built before version 2 still parses; a version 2 writer fills them.
 */
export const PaymentOrder = z
  .object({
    id: PaymentOrderId,
    billId: BillId.nullable().describe(
      "The bill this order pays; null for a pay-back batch, a refund or a cash transfer. One live order per WHOLE bill; part orders (partIndex) may be several.",
    ),
    fromIban: Iban,
    toIban: Iban,
    reference: z.string().min(1),
    amount: Money,
    state: PaymentOrderState,
    bankLink: z.url().nullable().describe("The bank's approval link or code MyBanx returns; null when refused."),
    movementId: MovementId.nullable().describe("The bank movement that paid it, once seen."),
    createdBy: PersonId.nullable().describe("null when a job built the order."),
    createdAt: IsoDateTime,
    subjectType: z.enum(["bill", "pay_back_batch", "refund", "cash_transfer"]).optional().describe("What the order pays; 'bill' for a version 1 order."),
    subjectId: z.string().min(1).nullable().optional().describe("The subject's id; the bill id for a version 1 order."),
    batchId: z.string().min(1).nullable().optional().describe("The pay-back or payment batch the order belongs to."),
    partIndex: z.number().int().min(1).max(20).nullable().optional().describe("The part of a partial payment (1 to 20); null for the whole amount."),
    requestedDate: IsoDate.nullable().optional().describe("The execution date asked of the bank (BILL-53)."),
    instant: z.boolean().optional().describe("An instant transfer (BILL-61)."),
    freeText: z.string().nullable().optional(),
    releaseState: z.enum(["not_needed", "waiting", "released"]).optional().describe("A release step before the hand-over."),
    failureCode: z.string().nullable().optional(),
    failureText: z.string().nullable().optional(),
    replacesId: PaymentOrderId.nullable().optional().describe("The failed order this one replaces."),
    tellSupplier: z.boolean().optional().describe("Tell the supplier when the payment leaves."),
    payeePersonId: PersonId.nullable().optional().describe("The person a pay-back pays."),
  })
  .strict();
export type PaymentOrder = z.infer<typeof PaymentOrder>;

// ---------- 15. event log ----------
export const EventLog = z
  .object({
    id: EventLogId,
    organisationId: OrganisationId,
    personId: PersonId.nullable().describe("null for tramp's own runs (bank read, matching, chase)."),
    action: z.string().min(1).describe("The route operationId or job name, e.g. 'approveBill', 'job.chase'."),
    recordId: z.string().min(1),
    at: IsoDateTime,
    detail: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
  })
  .strict()
  .describe("Append-only: never updated, never deleted.");
export type EventLog = z.infer<typeof EventLog>;

/** The 15 stores, by store name. TOTAL over StoreName (see primitives.ID_PREFIX). */
export const STORES = {
  organisation: Organisation,
  entity: Entity,
  person: Person,
  connection: Connection,
  movement: Movement,
  document: Document,
  pair: Pair,
  open_item: OpenItem,
  request: SupplierRequest,
  duplicate: Duplicate,
  supplier: Supplier,
  bill: Bill,
  approval: Approval,
  payment_order: PaymentOrder,
  event_log: EventLog,
} as const;
