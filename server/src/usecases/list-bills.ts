import { BillsApi, can } from "@tramp/contracts";
import type { Bill, BillStage, Money, Role } from "@tramp/contracts";
import type pg from "pg";
import type { z } from "zod";
import { accessOf, dbOf, sessionOf } from "../core/index.js";
import { approvalOf, approvalState, billOf, billWarnings, chainInputFor, entityOf, monthRange, OPEN_STAGES, orderOf, supplierOf, warnedOf } from "../domain/approval/index.js";
import { draftRowOf, recordOf } from "../domain/approval/bill-rows.js";
import { priceBillRows } from "../areas/bills-intake/fx/price-bills.js";
import type { ApprovalRowDb, BillContext, BillRowDb, EntityRowDb, OrderRowDb, PersonView, SupplierRowDb } from "../domain/approval/index.js";
import type { RouteInput, Session, UseCaseContext } from "../ports/index.js";

type BillRow = z.infer<typeof BillsApi.BillRow>;

/** Parameterised SQL on the pool or on one transaction's client. */
export type Sql = <R extends pg.QueryResultRow>(text: string, values: unknown[]) => Promise<R[]>;
export function sqlOf(q: pg.Pool | pg.PoolClient): Sql {
  return async <R extends pg.QueryResultRow>(text: string, values: unknown[]) => (await q.query<R>(text, values)).rows;
}

export const BILL_SELECT = `SELECT id, entity_id, supplier_id, number, total_cents::text AS total_cents, vat_cents::text AS vat_cents, total_currency, vat_currency,
  to_char(issued_on, 'YYYY-MM-DD') AS issued_on, to_char(due_on, 'YYYY-MM-DD') AS due_on, iban, reference, file_key, source, stage,
  created_by, created_at FROM bill`;

/**
 * GET /v1/bills: Bills by stage for a due month (absent = the service clock's month). Listed: the bills due in
 * the month, plus every bill still open (to_check, to_approve, to_pay) whatever its due date, so an unpaid bill
 * never drops off the screen (journey 3 on 17 Nov shows Delvaux, due 12 Dec). dueThisMonth and byStage count the
 * bills due in the month; needsYouCount every listed bill; the stage filter narrows `items` only.
 */
export async function listBills(ctx: UseCaseContext, input: RouteInput<undefined, z.infer<typeof BillsApi.ListBillsQuery>, undefined>): Promise<z.infer<typeof BillsApi.ListBillsResponse>> {
  const session = sessionOf(ctx);
  const sql = sqlOf(dbOf(ctx).pool);
  const month = input.query.month ?? ctx.ports.clock.today().slice(0, 7);
  const { start, end } = monthRange(month);
  const rows = await sql<BillRowDb>(
    `${BILL_SELECT} WHERE entity_id = ANY($1::text[]) AND ($2::text IS NULL OR entity_id = $2)
       AND ((due_on >= $3::date AND due_on < $4::date) OR stage = ANY($5::text[])) ORDER BY due_on NULLS LAST, id`,
    [session.entityIds, input.query.entityId ?? null, start, end, OPEN_STAGES],
  );
  const priced = await priceBillRows(rows);
  const records = priced.rows.map((r) => recordOf(r, priced.originals.get(r.id)));
  const c = await loadBillContext(sql, session, records.map((r) => (r.kind === "bill" ? r.bill : r.draft)));
  const all = records.map((r) => ({ ...(r.kind === "bill" ? rowOf(c, r.bill, session) : draftRowOf(c, r.draft)), ...(r.original ? { original: r.original } : {}), currency: r.currency }));
  const inMonth = all.filter((r) => r.dueOn !== null && r.dueOn >= start && r.dueOn < end && r.stage !== "rejected");
  const sumOf = (rs: readonly BillRow[]): Money => ({ cents: rs.reduce((s, r) => s + (r.amount?.cents ?? 0), 0), currency: "EUR" });
  const byStage = (stage: BillStage) => sumOf(inMonth.filter((r) => r.stage === stage));
  return {
    month, dueThisMonth: { count: inMonth.length, total: sumOf(inMonth) }, needsYouCount: all.filter((r) => r.needsYou).length,
    byStage: { to_check: byStage("to_check"), to_approve: byStage("to_approve"), to_pay: byStage("to_pay"), paid: byStage("paid") },
    items: input.query.stage === undefined ? all : all.filter((r) => r.stage === input.query.stage),
  };
}

/** One card. needsYou: this person may give the next approval, or may pay a bill to_pay that has no order yet. */
function rowOf(c: BillContext, bill: Bill, session: Session): Omit<BillRow, "currency"> {
  const entity = c.entities.get(bill.entityId);
  const supplier = c.suppliers.get(bill.supplierId);
  if (entity === undefined || supplier === undefined) throw new Error(`listBills: bill ${bill.id} lost its entity or supplier row`);
  const state = approvalState(chainInputFor(c, bill), session.personId);
  const order = c.orders.get(bill.id);
  const mayPay = bill.stage === "to_pay" && order === undefined && can({ status: "active", access: session.access }, "pay_bill", session.loneMode);
  return {
    billId: bill.id,
    entity: { id: entity.id, name: entity.name },
    supplier: { id: supplier.id, name: supplier.name },
    amount: bill.total,
    dueOn: bill.dueOn,
    stage: bill.stage,
    step: bill.stage === "to_approve" ? state.currentStep : null,
    stepsTotal: state.stepsTotal,
    warnings: warningsFor(c, bill),
    paidOn: order?.paidOn ?? null,
    needsYou: bill.stage === "to_approve" ? state.youMayApprove : mayPay,
  };
}

/** The warnings of one bill now (computed at read, never stored). */
export function warningsFor(c: BillContext, bill: Bill): ReturnType<typeof billWarnings> {
  return billWarnings(warnedOf(bill), { knownIbans: c.suppliers.get(bill.supplierId)?.knownIbans ?? [] }, c.siblings);
}

/**
 * The rows the chain and the warnings read for these bills (already inside the caller's scope). Entities, orders
 * and approvals are filtered on session.entityIds; people, suppliers and the sibling bills of repeated_bill on the
 * session's organisation (a warning must read the same for every viewer).
 */
export async function loadBillContext(sql: Sql, session: Session, bills: ReadonlyArray<Pick<Bill, "id" | "supplierId">>): Promise<BillContext> {
  const billIds = bills.map((b) => b.id);
  const supplierIds = [...new Set(bills.map((b) => b.supplierId))];
  const [entities, suppliers, people, approvals, siblings, orders] = await Promise.all([
    sql<EntityRowDb>(`SELECT id, organisation_id, name, bank_accounts, approval_threshold_cents::text AS approval_threshold_cents
      FROM entity WHERE id = ANY($1::text[]) AND organisation_id = $2`, [session.entityIds, session.organisationId]),
    sql<SupplierRowDb>(`SELECT id, organisation_id, name, email, email_domains, known_ibans FROM supplier WHERE id = ANY($1::text[]) AND organisation_id = $2`, [supplierIds, session.organisationId]),
    sql<{ id: string; organisation_id: string; name: string; status: PersonView["status"]; role: Role; whole_organisation: boolean; job_title: string | null; entity_ids: string[] }>(
      `SELECT p.id, p.organisation_id, p.name, p.status, p.role, p.whole_organisation, p.job_title,
         coalesce(array_agg(pe.entity_id ORDER BY pe.entity_id) FILTER (WHERE pe.entity_id IS NOT NULL), '{}') AS entity_ids
       FROM person p LEFT JOIN person_entity pe ON pe.person_id = p.id WHERE p.organisation_id = $1 GROUP BY p.id`, [session.organisationId]),
    sql<ApprovalRowDb>(`SELECT id, bill_id, person_id, step, verdict, at, reset FROM approval WHERE bill_id = ANY($1::text[]) AND entity_id = ANY($2::text[]) ORDER BY at, id`, [billIds, session.entityIds]),
    sql<BillRowDb>(`${BILL_SELECT} WHERE supplier_id = ANY($1::text[]) AND entity_id IN (SELECT id FROM entity WHERE organisation_id = $2)
      AND number IS NOT NULL AND total_cents IS NOT NULL AND due_on IS NOT NULL AND iban IS NOT NULL`, [supplierIds, session.organisationId]),
    sql<OrderRowDb>(`SELECT po.bill_id, po.state, po.created_at, po.bank_link, to_char(m.date, 'YYYY-MM-DD') AS paid_on
      FROM payment_order po LEFT JOIN movement m ON m.id = po.movement_id WHERE po.bill_id = ANY($1::text[]) AND po.entity_id = ANY($2::text[])`, [billIds, session.entityIds]),
  ]);
  const byBill = new Map<string, ApprovalRowDb[]>();
  for (const a of approvals) byBill.set(a.bill_id, [...(byBill.get(a.bill_id) ?? []), a]);
  return {
    entities: new Map(entities.map((e) => [e.id, entityOf(e)])),
    suppliers: new Map(suppliers.map((s) => [s.id, supplierOf(s)])),
    people: people.map((p) => ({ id: p.id, organisationId: p.organisation_id, name: p.name, status: p.status, access: accessOf(p, p.entity_ids), jobTitle: p.job_title })),
    approvals: new Map([...byBill].map(([id, rows]) => [id, rows.map(approvalOf)])),
    siblings: (await priceBillRows(siblings)).rows.filter((r) => r.total_cents !== null).map((r) => warnedOf(billOf(r))),
    orders: new Map(orders.map((o) => [o.bill_id, orderOf(o)])),
  };
}
