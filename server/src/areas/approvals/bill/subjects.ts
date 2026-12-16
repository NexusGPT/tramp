import type { V2 } from "@tramp/contracts";
import { registerApprovalSubject } from "../../../ports/v2/index.js";
import { amountForApproval } from "./approval-total.js";
import { registerSubjectType, type Q, type SubjectRow, type SubjectTypeDeclaration } from "../domain/subjects.js";

/**
 * The subject types this part declares until their areas declare them (APR-02): bill (version 1's table),
 * pay_back (0003, owned by svc-pay-backs) and payment_release (a version 1 payment order, owned by svc-bills-pay).
 * And the bill's onDecided: a bill under an entity policy moves its version 1 stage at the flow's end.
 */
const money = (cents: unknown, currency: unknown): V2.Money => ({ cents: Number(cents), currency: String(currency ?? "EUR") }) as V2.Money;
const common = {
  entity: (r: SubjectRow) => r.entityId, amount: (r: SubjectRow) => r.amount, requester: (r: SubjectRow) => r.requesterId, creator: (r: SubjectRow) => r.creatorId,
  triggers: ["submitted", "changed"] as const,
};

/** A bill's amount as its approval compares it (bill/approval-total.ts). */
async function approvalAmountOf(r: Record<string, unknown>): Promise<V2.Money | null> {
  if (r.total_cents === null || r.total_cents === undefined) return null;
  if (r.total_currency === null || r.total_currency === undefined || r.total_currency === "EUR") return money(r.total_cents, "EUR");
  return (await amountForApproval({ cents: Number(r.total_cents), currency: String(r.total_currency) }, (r.issued_on as string | null) ?? null, r.created_at as Date)) as V2.Money;
}
async function one(db: Q, query: string, values: unknown[], map: (r: Record<string, unknown>) => SubjectRow | Promise<SubjectRow>): Promise<SubjectRow | null> {
  const r = await db.query(query, values);
  return r.rows[0] ? map(r.rows[0]) : null;
}

export const BILL: SubjectTypeDeclaration = {
  ...common, type: "bill", money: true, conditionFields: ["amount", "supplier", "entity", "requester", "requester_role"], restartFields: ["amount", "supplier", "iban"],
  // the amount a condition reads: a foreign bill's euro value, or its own amount with no rate (bill/approval-total.ts)
  load: async (db, i) => one(db,
    `SELECT b.id, b.entity_id, b.total_cents, b.total_currency, to_char(b.issued_on, 'YYYY-MM-DD') AS issued_on, b.created_at, b.supplier_id, b.iban, b.created_by
       FROM bill b JOIN entity e ON e.id = b.entity_id WHERE b.id = $1 AND e.organisation_id = $2`,
    [i.subjectId, i.organisationId],
    async (r) => ({ id: String(r.id), entityId: String(r.entity_id), amount: await approvalAmountOf(r), requesterId: String(r.created_by ?? r.supplier_id), creatorId: String(r.created_by ?? r.supplier_id), fields: { supplier: r.supplier_id, iban: r.iban } })),
  summary: (r) => `Bill ${r.id}`, onApproved: "the bill moves to To pay", onRejected: "the bill is rejected",
};
export const PAY_BACK: SubjectTypeDeclaration = {
  ...common, type: "pay_back", money: true, conditionFields: ["amount", "merchant", "entity", "requester", "requester_role", "kind"], restartFields: ["amount"],
  load: (db, i) => one(db,
    `SELECT id, entity_id, amount_cents, amount_currency, payee_person_id, submitted_by, merchant, kind FROM pay_back WHERE id = $1 AND organisation_id = $2`,
    [i.subjectId, i.organisationId],
    (r) => ({ id: String(r.id), entityId: String(r.entity_id), amount: money(r.amount_cents, r.amount_currency), requesterId: String(r.payee_person_id), creatorId: String(r.submitted_by), fields: { merchant: r.merchant, kind: r.kind } })),
  summary: (r) => `Pay-back ${r.id}`, onApproved: "the pay-back joins the next payout", onRejected: "the pay-back is rejected",
};
export const PAYMENT_RELEASE: SubjectTypeDeclaration = {
  ...common, type: "payment_release", money: true, conditionFields: ["amount", "entity", "requester", "requester_role"], restartFields: ["amount"],
  load: (db, i) => one(db,
    `SELECT po.id, po.entity_id, po.amount_cents, po.created_by, po.bill_id FROM payment_order po JOIN entity e ON e.id = po.entity_id WHERE po.id = $1 AND e.organisation_id = $2`,
    [i.subjectId, i.organisationId],
    (r) => ({ id: String(r.id), entityId: String(r.entity_id), amount: money(r.amount_cents, "EUR"), requesterId: String(r.created_by), creatorId: String(r.created_by), fields: { bill: r.bill_id } })),
  summary: (r) => `Payment ${r.id}`, onApproved: "the payment goes to the bank app", onRejected: "the payment is cancelled",
};

const STAGE = { approved: "to_pay", rejected: "rejected", changes_requested: "to_check" } as const;

/** Registered once per process (register.ts). Each line answers its unregister. */
export function registerBuiltInSubjects(): Array<() => void> {
  return [
    registerSubjectType(BILL),
    registerSubjectType(PAY_BACK),
    registerSubjectType(PAYMENT_RELEASE),
    registerApprovalSubject("bill", {
      onDecided: async ({ subjectId, flowState, db }) => {
        await db.query(`UPDATE bill SET stage = $2 WHERE id = $1 AND stage = 'to_approve'`, [subjectId, STAGE[flowState]]);
      },
    }),
  ];
}
