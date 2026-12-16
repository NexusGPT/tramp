import type { BillsApi } from "@tramp/contracts";
import type { z } from "zod";
import { dbOf, sessionOf, withTransaction } from "../core/index.js";
import { resettingFields, stageAfterReset } from "../domain/approval/index.js";
import { ApiFailure } from "../ports/index.js";
import type { RouteInput, UseCaseContext } from "../ports/index.js";
import { billDetail, scopedBill, scopedRecord } from "./get-bill.js";
import { sqlOf, type Sql } from "./list-bills.js";
import { scanBillRow } from "../areas/bills-intake/intake/scan.js";

type BillDetail = z.infer<typeof BillsApi.BillDetail>;

/**
 * PATCH /v1/bills/{billId}: Correct a value tramp read. A new supplier, total or bank account resets every approval.
 * Absent = unchanged; `reference: null` clears it. A value equal to the current one changes nothing (an IBAN sent
 * again with other spacing resets nothing). A real change of supplier, total or IBAN marks every live approval
 * reset and sends to_pay back to to_approve (domain-approval); on a paid or rejected bill it is refused (conflict).
 * Once a payment order was handed to the bank, every correction is refused (conflict): the bank already holds it.
 */
export async function correctBill(
  ctx: UseCaseContext,
  input: RouteInput<z.infer<typeof BillsApi.BillParams>, undefined, z.infer<typeof BillsApi.CorrectBillBody>>,
): Promise<BillDetail> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const b = input.body;
  await withTransaction(db, async (client) => {
    const sql = sqlOf(client);
    const record = await scopedRecord(sql, session, input.params.billId, true);
    // A partial bill: a draft (to_check, no approval yet) or a foreign bill with no rate (any stage, approvals to reset).
    const bill = record.kind === "bill" ? record.bill : record.draft;
    await refuseWhenOrdered(sql, bill.id, session.entityIds);
    let stage = bill.stage;
    const own = (await sql<{ cents: string | null; currency: string }>(`SELECT total_cents::text AS cents, total_currency AS currency FROM bill WHERE id = $1`, [bill.id]))[0];
    // A bill keeps its currency (bill-pay.md:525): a euro `total` on a foreign bill is refused; `ownTotal` names the currency.
    if (b.total !== undefined && own !== undefined && own.currency !== "EUR") throw new ApiFailure("invalid", `this bill is in ${own.currency}: correct ownTotal, in its own currency`, { fields: [{ path: "/body/total", problem: `the bill is in ${own.currency}` }] });
    if (b.ownTotal !== undefined && own !== undefined && b.ownTotal.currency !== own.currency) throw new ApiFailure("invalid", `this bill is in ${own.currency}: its currency never changes after creation`, { fields: [{ path: "/body/ownTotal/currency", problem: `the bill is in ${own.currency}` }] });
    const ownChanged = b.ownTotal !== undefined && (String(b.ownTotal.cents) !== own?.cents) ? ["total"] : [];
    const changed = [...(record.kind === "bill" ? resettingFields(record.bill, { supplierId: b.supplierId, total: b.total, iban: b.iban }) : []), ...ownChanged, ...(await restartedBy(sql, session.organisationId, bill.id, b))];
    if (changed.length > 0 && (record.kind === "bill" || bill.stage !== "to_check")) {
      const after = stageAfterReset(bill.stage);
      if (!after.ok) throw new ApiFailure(after.error.code, after.error.message);
      stage = after.value;
      await sql(`UPDATE approval SET reset = true WHERE bill_id = $1 AND entity_id = ANY($2::text[]) AND reset = false`, [bill.id, session.entityIds]);
    }
    await sql(
      `UPDATE bill SET supplier_id = coalesce($3, supplier_id), number = coalesce($4, number), total_cents = coalesce($5::bigint, total_cents),
         due_on = coalesce($6::date, due_on), iban = coalesce($7, iban),
         reference = CASE WHEN $8 THEN $9 ELSE reference END, stage = $10, payment_date = coalesce($11::date, payment_date)
       WHERE id = $1 AND entity_id = ANY($2::text[])`,
      [bill.id, session.entityIds, b.supplierId ?? null, b.number ?? null, b.ownTotal?.cents ?? b.total?.cents ?? null, b.dueOn ?? null, b.iban ?? null, b.reference !== undefined, b.reference ?? null, stage, b.paymentDate ?? null],
    );
    // A new bank account or supplier runs the alert scan of bill-pay.md BILL-72, as every path that writes an IBAN does.
    if (b.iban !== undefined || b.supplierId !== undefined) await scanBillRow(sql, session.organisationId, bill.id);
  });
  return billDetail(ctx, sqlOf(db.pool), input.params.billId);
}

/** POST /v1/bills/{billId}/submit: The values are checked: the bill goes to approval (to_check → to_approve only). */
/** The fields this correction changes beyond supplier, total and IBAN that restart approvals: the payment date always,
 * and the fields the organisation added to its restart list (bill_setting.restart_list, bill-pay.md:527). */
async function restartedBy(sql: Sql, organisationId: string, billId: string, b: z.infer<typeof BillsApi.CorrectBillBody>): Promise<string[]> {
  const now = (await sql<{ payment_date: string | null; number: string | null; due_on: string | null; reference: string | null }>(
    `SELECT to_char(payment_date, 'YYYY-MM-DD') AS payment_date, number, to_char(due_on, 'YYYY-MM-DD') AS due_on, reference FROM bill WHERE id = $1`, [billId]))[0];
  const added = (await sql<{ l: string[] }>(`SELECT restart_list AS l FROM bill_setting WHERE organisation_id = $1`, [organisationId]))[0]?.l ?? [];
  const asked = { paymentDate: [b.paymentDate, now?.payment_date], number: [b.number, now?.number], dueOn: [b.dueOn, now?.due_on], reference: [b.reference, now?.reference] } as const;
  return (Object.keys(asked) as Array<keyof typeof asked>).filter((f) => (f === "paymentDate" || added.includes(f)) && asked[f][0] !== undefined && asked[f][0] !== asked[f][1]);
}

export async function submitBill(ctx: UseCaseContext, input: RouteInput<z.infer<typeof BillsApi.BillParams>, undefined, undefined>): Promise<BillDetail> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  await withTransaction(db, async (client) => {
    const sql = sqlOf(client);
    const bill = await scopedBill(sql, session, input.params.billId, true);
    if (bill.stage !== "to_check") throw new ApiFailure("conflict", `this bill is ${bill.stage}: only a bill to check goes to approval`);
    await sql(`UPDATE bill SET stage = 'to_approve' WHERE id = $1 AND entity_id = ANY($2::text[])`, [bill.id, session.entityIds]);
  });
  return billDetail(ctx, sqlOf(db.pool), input.params.billId);
}

async function refuseWhenOrdered(sql: Sql, billId: string, entityIds: readonly string[]): Promise<void> {
  const orders = await sql<{ state: string }>(`SELECT state FROM payment_order WHERE bill_id = $1 AND entity_id = ANY($2::text[])`, [billId, entityIds]);
  const order = orders[0];
  if (order !== undefined) throw new ApiFailure("conflict", `this bill already has a payment order (${order.state}): it cannot change`);
}
