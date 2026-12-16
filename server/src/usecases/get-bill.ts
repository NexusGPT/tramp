import { BillsApi } from "@tramp/contracts";
import type { Bill, Money } from "@tramp/contracts";
import type { z } from "zod";
import { SIGNED_LINK_SECONDS } from "../adapters/files/index.js";
import { dbOf, notFound, sessionOf } from "../core/index.js";
import { ApiFailure } from "../ports/index.js";
import { approvalState, chainInputFor, fileOfKey, paymentPreviewOf } from "../domain/approval/index.js";
import { recordOf } from "../domain/approval/bill-rows.js";
import { refsOf } from "../domain/approval/bill-view.js";
import { priceBillRows } from "../areas/bills-intake/fx/price-bills.js";
import { alertsOf } from "../areas/bills-intake/usecases/alerts-of.js";
import type { BillRecord } from "../domain/approval/bill-rows.js";
import type { BillRowDb } from "../domain/approval/index.js";
import type { RouteInput, Session, UseCaseContext } from "../ports/index.js";
import { BILL_SELECT, loadBillContext, sqlOf, warningsFor, type Sql } from "./list-bills.js";

type BillDetail = z.infer<typeof BillsApi.BillDetail>;

/** GET /v1/bills/{billId}: One bill, its warnings, its approval steps and, once approved, the payment preview. */
export async function getBill(ctx: UseCaseContext, input: RouteInput<z.infer<typeof BillsApi.BillParams>, undefined, undefined>): Promise<BillDetail> {
  return billDetail(ctx, sqlOf(dbOf(ctx).pool), input.params.billId);
}

/** One bill of the caller's scope; `lock` takes its row lock (inside a transaction). Missing or out of scope: not_found. */
export async function scopedRecord(sql: Sql, session: Session, billId: string, lock = false): Promise<BillRecord> {
  const rows = await sql<BillRowDb>(`${BILL_SELECT} WHERE id = $1 AND entity_id = ANY($2::text[])${lock ? " FOR UPDATE" : ""}`, [billId, session.entityIds]);
  const row = rows[0];
  if (row === undefined) throw notFound();
  const priced = await priceBillRows([row]);
  return recordOf(priced.rows[0] ?? row, priced.originals.get(row.id));
}

/** A whole bill of the caller's scope; a draft still missing a field is refused (`invalid`, naming each). */
export async function scopedBill(sql: Sql, session: Session, billId: string, lock = false): Promise<Bill> {
  const record = await scopedRecord(sql, session, billId, lock);
  if (record.kind === "bill") return record.bill;
  throw new ApiFailure("invalid", `this bill is a draft still missing: ${record.missing.join(", ")}`, { fields: record.missing.map((f) => ({ path: `/bill/${f}`, problem: "required" })) });
}

/** The BillDetail answer every bill route returns, read fresh after any write. */
export async function billDetail(ctx: UseCaseContext, sql: Sql, billId: string): Promise<BillDetail> {
  const session = sessionOf(ctx);
  const record = await scopedRecord(sql, session, billId);
  const original = { ...(record.original ? { original: record.original } : {}), currency: record.currency };
  if (record.kind === "draft") return { ...(await draftDetail(ctx, sql, record.draft)), ...original };
  const bill = record.bill;
  const c = await loadBillContext(sql, session, [bill]);
  const entity = c.entities.get(bill.entityId);
  const supplier = c.suppliers.get(bill.supplierId);
  if (entity === undefined || supplier === undefined) throw new Error(`billDetail: bill ${bill.id} lost its entity or supplier`);
  const input = chainInputFor(c, bill);
  const order = c.orders.get(bill.id) ?? null;
  const { fileName, contentType } = fileOfKey(bill.fileKey);
  const balance = bill.stage === "to_pay" && order === null ? await balanceOf(ctx, entity.bankAccounts[0]?.iban) : null;
  return {
    billId: bill.id, entity: { id: entity.id, name: entity.name }, supplier: { id: supplier.id, name: supplier.name },
    number: bill.number, amount: bill.total, vat: bill.vat, issuedOn: bill.issuedOn, dueOn: bill.dueOn, iban: bill.iban,
    lastPaidIban: await lastPaidIban(sql, session, supplier.knownIbans),
    reference: bill.reference,
    file: await ctx.ports.files.signedRead({ key: bill.fileKey, fileName, contentType, expiresInSeconds: SIGNED_LINK_SECONDS }),
    source: bill.source,
    stage: bill.stage,
    addedBy: bill.createdBy === null ? null : input.refOf(bill.createdBy),
    warnings: warningsFor(c, bill),
    approval: approvalState(input, session.personId),
    payment: paymentPreviewOf(bill, entity, supplier.name, balance),
    paymentOrder: order === null ? null : { state: order.state, createdAt: order.createdAt, bankLink: order.bankLink },
    alerts: await alertsOf(sql, bill.id), ...original,
  };
}

/** The detail of a draft: what is known so far; no warnings, payment or order; steps only once its total is known. */
async function draftDetail(ctx: UseCaseContext, sql: Sql, d: z.infer<typeof BillsApi.DraftBill>): Promise<Omit<BillDetail, "currency">> {
  const session = sessionOf(ctx);
  const c = await loadBillContext(sql, session, [d]);
  const entity = c.entities.get(d.entityId);
  const supplier = c.suppliers.get(d.supplierId);
  if (entity === undefined || supplier === undefined) throw new Error(`billDetail: draft ${d.id} lost its entity or supplier`);
  const total = d.total;
  const { fileName, contentType } = fileOfKey(d.fileKey);
  return {
    billId: d.id, entity: { id: entity.id, name: entity.name }, supplier: { id: supplier.id, name: supplier.name }, number: d.number, amount: total, vat: d.vat,
    issuedOn: d.issuedOn, dueOn: d.dueOn, iban: d.iban, lastPaidIban: await lastPaidIban(sql, session, supplier.knownIbans), reference: d.reference,
    file: await ctx.ports.files.signedRead({ key: d.fileKey, fileName, contentType, expiresInSeconds: SIGNED_LINK_SECONDS }), source: d.source, stage: d.stage,
    addedBy: d.createdBy === null ? null : refsOf(c.people)(d.createdBy), warnings: [],
    approval: total === null ? null : approvalState(chainInputFor(c, { ...d, total }), session.personId), payment: null, paymentOrder: null,
    alerts: await alertsOf(sql, d.id),
  };
}

/**
 * "Last paid to": the supplier's known account of the latest outgoing payment the caller can see; with none
 * seen, the last known account (knownIbans = accounts paid before); null for a supplier never paid.
 */
async function lastPaidIban(sql: Sql, session: Session, knownIbans: readonly string[]): Promise<string | null> {
  if (knownIbans.length === 0) return null;
  const compact = knownIbans.map((i) => i.replace(/\s+/g, "").toUpperCase());
  const rows = await sql<{ counterparty_iban: string }>(
    `SELECT counterparty_iban FROM movement
     WHERE entity_id = ANY($1::text[]) AND direction = 'out' AND upper(replace(counterparty_iban, ' ', '')) = ANY($2::text[])
     ORDER BY date DESC, time DESC NULLS LAST, id DESC LIMIT 1`,
    [session.entityIds, compact],
  );
  return rows[0]?.counterparty_iban ?? knownIbans[knownIbans.length - 1] ?? null;
}

/** The paying account's balance for "balance after"; a bank that fails or does not say gives null (logged). */
async function balanceOf(ctx: UseCaseContext, iban: string | undefined): Promise<Money | null> {
  if (iban === undefined) return null;
  try {
    return await ctx.ports.bank.balance({ iban });
  } catch (error) {
    console.error(`getBill: bank balance of ${iban.slice(0, 4)}…${iban.slice(-4)} failed, balance after shown as unknown: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}
