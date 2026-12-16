import { z } from "zod";
import { BillId, EntityId, Iban, IsoDate, IsoDateTime, IsoMonth, Money, SignedFileLink, SupplierId, UploadedFile } from "../primitives.js";
import { Bill, BillStage, BillWarning, DocumentSource, PaymentOrderState } from "../stores.js";
import { EntityRef, PaymentPreview, PersonRef, SupplierRef } from "./views.js";

export const ListBillsQuery = z
  .object({ entityId: EntityId.optional(), month: IsoMonth.optional().describe("Due month; absent = the current month. The list also holds every bill still open (to_check, to_approve, to_pay) whatever its due date; dueThisMonth and byStage count the due month only."), stage: BillStage.optional() })
  .strict();

/**
 * A partial bill: a draft at `to_check` whose number, total, due date or IBAN is not known yet (bill-pay.md BILL-11,
 * BILL-22), or a foreign bill whose euro value is not known (no ECB rate on or before its date: docs/CORE-SEAMS-V2.md
 * "A foreign bill on version 1 screens"; its own amount is in `original`). submitBill, approve and reject refuse a
 * partial bill (`invalid`, naming each missing field).
 */
export const DraftField = z.enum(["number", "total", "dueOn", "iban"]);
export const DraftBill = Bill.extend({
  number: z.string().min(1).nullable(),
  total: Money.nullable(),
  dueOn: IsoDate.nullable(),
  iban: Iban.nullable(),
}).strict();

/** A foreign bill's own amount and the ECB rate date used; rateDate null: no rate known, the euro amount is null and the bill is left out of euro sums. */
export const OriginalAmount = z
  .object({
    amount: z.object({ cents: z.number().int().min(0), currency: z.string().regex(/^[A-Z]{3}$/) }).strict(),
    rateDate: IsoDate.nullable(),
  })
  .strict();

export const BillRow = z
  .object({
    billId: BillId,
    entity: EntityRef,
    supplier: SupplierRef,
    amount: Money.nullable().describe("The euro amount; null for a draft whose total is not known yet, or a foreign bill with no ECB rate (see original)."),
    dueOn: IsoDate.nullable().describe("null only for a draft whose due date is not known yet."),
    stage: BillStage,
    step: z.union([z.literal(1), z.literal(2)]).nullable().describe("The step waiting; null when not in to_approve."),
    stepsTotal: z.union([z.literal(1), z.literal(2)]).nullable().describe("null only for a draft with no total: the steps depend on it."),
    warnings: z.array(BillWarning),
    paidOn: IsoDate.nullable(),
    needsYou: z.boolean().describe("This person may give the next approval (or pay, when to_pay)."),
    original: OriginalAmount.optional().describe("A foreign bill's own amount; `amount` is its euro value at the ECB rate of its date."),
    currency: z.string().regex(/^[A-Z]{3}$/).describe("The bill's own currency (its total's, EUR when not read yet): a total typed on a draft is sent in it."),
  })
  .strict();

export const ListBillsResponse = z
  .object({
    month: IsoMonth,
    dueThisMonth: z.object({ count: z.number().int().min(0), total: Money }).strict(),
    needsYouCount: z.number().int().min(0),
    byStage: z.object({ to_check: Money, to_approve: Money, to_pay: Money, paid: Money }).strict(),
    items: z.array(BillRow),
  })
  .strict();

export const AddBillBody = z.object({ entityId: EntityId, source: z.enum(["photo", "upload"]), file: UploadedFile }).strict();
export const BillParams = z.object({ billId: BillId }).strict();

/**
 * How the bill is approved, computed by domain-approval at read.
 * alone: lone-person mode ('You approve alone') · one_step: under the threshold · two_steps: at or above it ·
 * blocked_needs_second_finance_lead: the only finance lead added it ('needs a second finance lead' + Invite) ·
 * blocked_needs_approver: a team bill whose only possible approver is its creator (nobody else active with this
 * entity in scope may approve); the screen says "needs another approver" and offers Invite. The creator is never
 * let through to unblock it (same rule as the finance-lead case).
 */
export const ApprovalMode = z.enum(["alone", "one_step", "two_steps", "blocked_needs_second_finance_lead", "blocked_needs_approver"]);
export const WhyNotYou = z.enum([
  "you_added_it",
  "not_your_step",
  "needs_finance_lead",
  "already_approved",
  "not_in_stage",
  "read_only_role",
]);
export const ApprovalStep = z
  .object({
    step: z.union([z.literal(1), z.literal(2)]),
    rule: z.string().describe("e.g. 'Centre manager' or 'Parent finance · bills of €500 and more'."),
    expected: PersonRef.nullable().describe("Who is expected to approve this step, when one person is."),
    verdict: z.enum(["approved", "rejected"]).nullable(),
    by: PersonRef.nullable(),
    at: IsoDateTime.nullable(),
  })
  .strict();
export const ApprovalState = z
  .object({
    mode: ApprovalMode,
    stepsTotal: z.union([z.literal(1), z.literal(2)]),
    currentStep: z.union([z.literal(1), z.literal(2)]).nullable().describe("null once every step is approved or the bill is rejected."),
    steps: z.array(ApprovalStep).min(1).max(2),
    youMayApprove: z.boolean(),
    whyNotYou: WhyNotYou.nullable(),
  })
  .strict();

/** A `bill_alert` of bill-pay.md:408 as the Bill screen shows it (BILL-72); a red one is dismissed only with a reason. */
export const BillAlertView = z
  .object({
    id: z.string().regex(/^bla_[0-9a-z]{6,40}$/),
    kind: z.enum(["new_bank_account", "unusual_amount", "name_mismatch", "repeated_bill", "same_number"]),
    severity: z.enum(["yellow", "red"]),
    detail: z.string().nullable(),
    dismissedBy: z.string().nullable(),
    dismissedAt: IsoDateTime.nullable(),
    dismissReason: z.string().nullable(),
  })
  .strict();

export const BillDetail = z
  .object({
    billId: BillId,
    entity: EntityRef,
    supplier: SupplierRef,
    number: z.string().nullable().describe("null, like amount, dueOn and iban, only for a partial bill (DraftBill); amount is the euro value."),
    amount: Money.nullable(),
    vat: Money.nullable(),
    issuedOn: IsoDate.nullable(),
    dueOn: IsoDate.nullable(),
    iban: Iban.nullable(),
    lastPaidIban: Iban.nullable().describe("The supplier's account of the last paid bill ('Last paid to')."),
    reference: z.string().nullable(),
    file: SignedFileLink,
    source: DocumentSource,
    stage: BillStage,
    addedBy: PersonRef.nullable(),
    warnings: z.array(BillWarning),
    approval: ApprovalState.nullable().describe("null only for a draft with no total: the steps depend on it."),
    payment: PaymentPreview.nullable().describe("Present from stage to_pay: the Confirm payment screen."),
    paymentOrder: z
      .object({ state: PaymentOrderState, createdAt: IsoDateTime, bankLink: z.url().nullable() })
      .strict()
      .nullable(),
    original: OriginalAmount.optional().describe("A foreign bill's own amount; `amount` is its euro value at the ECB rate of its date."),
    alerts: z.array(BillAlertView).optional().describe("The bill's alerts (bill-pay.md BILL-72), open ones first; absent from a version 1 service."),
    currency: z.string().regex(/^[A-Z]{3}$/).describe("The bill's own currency (its total's, EUR when not read yet): a total typed on a draft is sent in it."),
  })
  .strict();

/**
 * Correct a value tramp read. Absent = unchanged; `reference: null` = clear it.
 * A change of supplierId, total or iban resets every approval (R-012).
 */
export const CorrectBillBody = z
  .object({
    supplierId: SupplierId.optional(),
    number: z.string().min(1).optional(),
    total: Money.optional(),
    dueOn: IsoDate.optional(),
    iban: Iban.optional(),
    reference: z.string().min(1).nullable().optional(),
    paymentDate: IsoDate.optional().describe("The date to pay (bill-pay.md:399); a change restarts approvals, like supplier, total and IBAN."),
    ownTotal: z
      .object({ cents: z.number().int().min(0), currency: z.string().regex(/^[A-Z]{3}$/) })
      .strict()
      .optional()
      .describe("The total in the bill's own currency, which must be that currency: a bill's currency never changes after creation (bill-pay.md:525). On a foreign bill `total`, in euros, is refused."),
  })
  .strict();

export const ApproveBillBody = z
  .object({ warningsShown: z.array(BillWarning).describe("The warnings on screen at the tap; must equal the bill's warnings.") })
  .strict();
export const RejectBillBody = z.object({ reason: z.string().min(1).max(500) }).strict();
