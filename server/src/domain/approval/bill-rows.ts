import { BankAccount, Bill, BillsApi, PaymentOrderState, Supplier } from "@tramp/contracts";
import type { Money } from "@tramp/contracts";
import { z } from "zod";
import { brusselsDateTime } from "../../ports/clock.js";
import { refsOf } from "./bill-view.js";
import { approvalState } from "./state.js";
import type { ChainApproval, ChainEntity, ChainInput, ChainPerson } from "./types.js";
import type { WarnedBill } from "./warnings.js";

/**
 * Database rows of the bill screens → the contract's records, each parsed by its schema at the load boundary
 * (never cast). Pure: the bill use cases run the queries (snake_case columns, docs/CONTRACT.md "## Stores and
 * columns"; bigint cents as text, dates as YYYY-MM-DD text, instants as Date) and hand the rows here.
 */
/** A bill row. number, total, due date and IBAN are null only on a draft (stage to_check, BillsApi.DraftBill). */
export interface BillRowDb {
  id: string; entity_id: string; supplier_id: string; number: string | null; total_cents: string | null; vat_cents: string | null;
  issued_on: string | null; due_on: string | null; iban: string | null; reference: string | null; file_key: string; source: string;
  stage: string; created_by: string | null; created_at: Date; total_currency?: string | null; vat_currency?: string | null;
}
export interface EntityRowDb { id: string; organisation_id: string; name: string; bank_accounts: unknown; approval_threshold_cents: string }
export interface SupplierRowDb { id: string; organisation_id: string; name: string; email: string | null; email_domains: string[]; known_ibans: string[] }
export interface ApprovalRowDb { id: string; bill_id: string; person_id: string; step: number; verdict: string; at: Date; reset: boolean }
export interface OrderRowDb { bill_id: string; state: string; created_at: Date; bank_link: string | null; paid_on: string | null }

export interface EntityView extends ChainEntity { name: string; bankAccounts: BankAccount[] }
export type PersonView = ChainPerson & { name: string };
export interface OrderView { state: z.infer<typeof PaymentOrderState>; createdAt: string; bankLink: string | null; paidOn: string | null }

/** Everything the chain and the warnings of a set of bills read, keyed by id. */
export interface BillContext {
  entities: Map<string, EntityView>;
  suppliers: Map<string, Supplier>;
  /** EVERY person of the organisation, invited and removed included (lone mode counts them). */
  people: PersonView[];
  approvals: Map<string, ChainApproval[]>;
  /** The organisation's bills of the same suppliers, for repeated_bill. */
  siblings: WarnedBill[];
  orders: Map<string, OrderView>;
}

const cents = (text: string): number => {
  const n = Number(text);
  if (!Number.isSafeInteger(n)) throw new Error(`bill rows: ${text} is not a whole number of cents`);
  return n;
};
const eur = (text: string): Money => ({ cents: cents(text), currency: "EUR" });

const fieldsOf = (r: BillRowDb) => ({
  id: r.id, entityId: r.entity_id, supplierId: r.supplier_id, number: r.number, total: r.total_cents === null ? null : eur(r.total_cents),
  vat: r.vat_cents === null ? null : eur(r.vat_cents), issuedOn: r.issued_on, dueOn: r.due_on, iban: r.iban, reference: r.reference,
  fileKey: r.file_key, source: r.source, stage: r.stage, createdBy: r.created_by, createdAt: brusselsDateTime(r.created_at),
});

/** The fields a draft still lacks (empty for a whole bill). */
export function missingOf(r: BillRowDb): Array<z.infer<typeof BillsApi.DraftField>> {
  const absent = { number: r.number, total: r.total_cents, dueOn: r.due_on, iban: r.iban };
  return BillsApi.DraftField.options.filter((f) => absent[f] === null);
}

/** A whole bill. A draft row (stage to_check, a field still missing) is not one: read it with recordOf. */
export function billOf(r: BillRowDb): Bill {
  return Bill.parse(fieldsOf(r));
}

type Original = z.infer<typeof BillsApi.OriginalAmount>;
export type BillRecord = ({ kind: "bill"; bill: Bill } | { kind: "draft"; draft: z.infer<typeof BillsApi.DraftBill>; missing: Array<z.infer<typeof BillsApi.DraftField>> }) & { original?: Original; currency: string };
/** A bill row (euro values already priced) as the screens read it: a whole bill, or a partial one; a foreign bill's own amount rides along. */
export function recordOf(r: BillRowDb, original?: Original): BillRecord {
  const missing = missingOf(r);
  const own = { ...(original === undefined ? {} : { original }), currency: original?.amount.currency ?? r.total_currency ?? "EUR" };
  if (missing.length === 0) return { kind: "bill", bill: billOf(r), ...own };
  return { kind: "draft", draft: BillsApi.DraftBill.parse(fieldsOf(r)), missing, ...own };
}

export function entityOf(r: EntityRowDb): EntityView {
  return {
    id: r.id, organisationId: r.organisation_id, name: r.name,
    bankAccounts: z.array(BankAccount).parse(r.bank_accounts), approvalThreshold: eur(r.approval_threshold_cents),
  };
}

export function supplierOf(r: SupplierRowDb): Supplier {
  return Supplier.parse({ id: r.id, organisationId: r.organisation_id, name: r.name, email: r.email, emailDomains: r.email_domains, knownIbans: r.known_ibans });
}

const Step = z.union([z.literal(1), z.literal(2)]);
const Verdict = z.enum(["approved", "rejected"]);
export function approvalOf(r: ApprovalRowDb): ChainApproval {
  return { personId: r.person_id, step: Step.parse(r.step), verdict: Verdict.parse(r.verdict), at: brusselsDateTime(r.at), reset: r.reset };
}

export function orderOf(r: OrderRowDb): OrderView {
  return { state: PaymentOrderState.parse(r.state), createdAt: brusselsDateTime(r.created_at), bankLink: r.bank_link, paidOn: r.paid_on };
}

export function warnedOf(b: Pick<Bill, "id" | "supplierId" | "number" | "total" | "iban" | "createdAt">): WarnedBill {
  return { id: b.id, supplierId: b.supplierId, number: b.number, total: b.total, iban: b.iban, createdAt: b.createdAt };
}

/** The chain input of one bill (domain-approval), names through the contract's personRef. */
export function chainInputFor(c: BillContext, bill: Pick<Bill, "id" | "entityId" | "total" | "stage" | "createdBy">): ChainInput {
  const entity = c.entities.get(bill.entityId);
  if (entity === undefined) throw new Error(`chainInputFor: no entity row for bill ${bill.id}`);
  return {
    bill: { id: bill.id, entityId: bill.entityId, total: bill.total, stage: bill.stage, createdBy: bill.createdBy },
    entity: { id: entity.id, organisationId: entity.organisationId, approvalThreshold: entity.approvalThreshold },
    people: c.people,
    approvals: c.approvals.get(bill.id) ?? [],
    refOf: refsOf(c.people),
  };
}

/** A draft's card (to_check, a field not known yet): no warning; no steps until its total is known. Drafts are no siblings. */
/** The row without its currency: the caller adds the record's own currency (recordOf). */
export function draftRowOf(c: BillContext, d: z.infer<typeof BillsApi.DraftBill>): Omit<z.infer<typeof BillsApi.BillRow>, "currency"> {
  const [entity, supplier, total] = [c.entities.get(d.entityId), c.suppliers.get(d.supplierId), d.total];
  if (entity === undefined || supplier === undefined) throw new Error(`draftRowOf: draft ${d.id} lost its entity or supplier row`);
  const stepsTotal = total === null ? null : approvalState(chainInputFor(c, { ...d, total }), "").stepsTotal;
  return { billId: d.id, entity: { id: entity.id, name: entity.name }, supplier: { id: supplier.id, name: supplier.name }, amount: total, dueOn: d.dueOn, stage: d.stage, step: null, stepsTotal, warnings: [], paidOn: null, needsYou: false };
}
