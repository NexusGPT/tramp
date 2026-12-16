import { BankAccount, Iban, PaymentOrder } from "@tramp/contracts";
import { PaymentsApi } from "@tramp/contracts";
import type { BillsApi } from "@tramp/contracts";
import type pg from "pg";
import { z } from "zod";
import type { OrderRow } from "../areas/bills-pay/adapters/postgres.js";
import { euroValueOf } from "../areas/bills-pay/adapters/postgres.js";
import { ordersAreVersion2 } from "../areas/bills-pay/schema.js";
import { PAY_LOCK_SPACE, payBill } from "../areas/bills-pay/usecases/pay-bill.js";
import type { OrderHandOff } from "../areas/bills-pay/usecases/release.js";
import { dbOf, newId, notFound, sessionOf } from "../core/index.js";
import { ApiFailure, brusselsDateTime, requireBillApprovalGuards } from "../ports/index.js";
import type { RouteInput, Session, UseCaseContext } from "../ports/index.js";

type Input = RouteInput<z.infer<typeof BillsApi.BillParams>, undefined, z.infer<typeof PaymentsApi.CreatePaymentOrderBody>>;
type Answer = z.infer<typeof PaymentsApi.CreatePaymentOrderResponse>;
type Order = z.infer<typeof PaymentOrder>;
type PaidOrder = z.infer<typeof PaymentsApi.PaidOrder>;
export type PayLog = (line: string) => void;

const BillRow = z.object({ entity_id: z.string(), number: z.string(), total_cents: z.coerce.number().int(), total_currency: z.string(), iban: Iban, reference: z.string().nullable(), stage: z.string(), supplier: z.string(), bank_accounts: z.array(BankAccount) });
type BillRow = z.infer<typeof BillRow>;

/**
 * POST /v1/bills/{billId}/payment-order: Pay with your bank (version 1's request, extended by bill-pay.md: parts,
 * instant, tellSupplier, requestedDate, the release step, holds). Built by the bills-pay area.
 * - With migration 0004 (every database migrated from master): the area's payBill.
 * - On a database built from 0001 and 0002 only (version 1's Pay tests): version 1's single order, below, for an empty
 *   body; a body naming parts, Instant or a date answers 501 not_built (it needs 0004).
 * Both ask every bill approval guard (requireBillApprovalGuards) inside their transaction, on the locked bill, before
 * any write: the first refusal answers 403 not_allowed with the guard's text.
 * Money: every order carries its bill's own amount and currency (the bank pays the invoice's currency), never a euro
 * value; for a foreign order the answer adds `euroValue`, the converted figure that says so (null with no ECB rate).
 */
export async function createPaymentOrder(ctx: UseCaseContext, input: Input, log: PayLog = (line) => console.error(line)): Promise<Answer> {
  const db = dbOf(ctx);
  const session = sessionOf(ctx);
  const billId = input.params.billId;
  const body = input.body ?? {};
  if (await ordersAreVersion2(db)) {
    const { orders } = await payBill(ctx, billId, body, log);
    const answer = answerOf(orders, body.parts !== undefined);
    const own = answer.paymentOrder.amount;
    return own.currency === "EUR" ? answer : { ...answer, euroValue: await euroValueOf(db.pool, billId, own) };
  }
  if (Object.keys(body).length > 0) throw new ApiFailure("not_built", "paying in parts, by Instant or at a date needs migration 0004 (payment_order's release state and payment_order_bill)");
  return payVersion1(ctx, session, billId, log);
}

/** The contract's answer: the first order and its hand-off, and every order when the body named parts. */
function answerOf(orders: Array<{ order: OrderRow; handOff: OrderHandOff }>, withParts: boolean): Answer {
  const first = orders[0];
  if (first === undefined) throw new ApiFailure("internal", "Pay wrote no order");
  const h = first.handOff;
  if (h.kind === "cancelled") throw new ApiFailure("not_allowed", `the payment release was refused: ${h.why}`);
  return PaymentsApi.CreatePaymentOrderResponse.parse({
    paymentOrder: contractOrder(first.order),
    handOff: h,
    ...(withParts ? { parts: orders.map((o) => contractOrder(o.order)) } : {}),
  });
}

/** The order with its own amount and currency (PaidOrder), parsed, never cast. */
function contractOrder(o: OrderRow): PaidOrder {
  return PaymentsApi.PaidOrder.parse({
    id: o.id, billId: o.billId, fromIban: o.fromIban, toIban: o.toIban, reference: o.reference, amount: o.amount, state: o.state,
    bankLink: o.bankLink, movementId: o.movementId, createdBy: o.createdBy, createdAt: o.createdAt,
  });
}

// ------------------------------------------------------------------ version 1's single order (before migration 0004)

/**
 * ONE payment order per bill, refused before every approval. Order of work (ledger before effect): one Pay per bill
 * holds an advisory lock (a second press meanwhile = conflict) → in one transaction the bill row is locked, checked
 * (stage to_pay, live approvals) and the order row is CLAIMED → only then the bank is called, with the order id as its
 * idempotency key. A bank that did not answer leaves the order unfinished (no link, not refused): the next Pay retries
 * the SAME order id, which the bank replays. Delete this branch the day 0004 is on every database.
 */
async function payVersion1(ctx: UseCaseContext, session: Session, billId: string, log: PayLog): Promise<Answer> {
  const client = await dbOf(ctx).pool.connect();
  let broken = false;
  try {
    const lock = await client.query<{ ok: boolean }>("SELECT pg_try_advisory_lock($1, hashtext($2)) AS ok", [PAY_LOCK_SPACE, billId]);
    if (lock.rows[0]?.ok !== true) throw new ApiFailure("conflict", "a payment of this bill is being created");
    try {
      const { bill, order } = await claimOrder(client, ctx, session, billId);
      return await handToBankVersion1(client, ctx, bill, order, log);
    } finally {
      // a failed unlock drops the connection, which frees the lock with it
      await client.query("SELECT pg_advisory_unlock($1, hashtext($2))", [PAY_LOCK_SPACE, billId]).catch((e: unknown) => ((broken = true), log(`createPaymentOrder ${billId}: unlock failed: ${String(e)}`)));
    }
  } finally {
    client.release(broken);
  }
}

async function claimOrder(client: pg.PoolClient, ctx: UseCaseContext, s: Session, billId: string): Promise<{ bill: BillRow; order: Order }> {
  await client.query("BEGIN");
  try {
    const found = await client.query(
      `SELECT b.entity_id, b.number, b.total_cents, b.total_currency, b.iban, b.reference, b.stage, s.name AS supplier, e.bank_accounts
       FROM bill b JOIN supplier s ON s.id = b.supplier_id JOIN entity e ON e.id = b.entity_id
       WHERE b.id = $1 AND b.entity_id = ANY($2::text[]) AND e.organisation_id = $3 FOR UPDATE OF b`,
      [billId, s.entityIds, s.organisationId],
    );
    if (found.rowCount !== 1) throw notFound();
    const bill = BillRow.parse(found.rows[0]);
    const earlier = await client.query("SELECT * FROM payment_order WHERE bill_id = $1 AND entity_id = ANY($2::text[])", [billId, s.entityIds]);
    if (earlier.rows[0] !== undefined) {
      const order = orderOf(earlier.rows[0]);
      if (order.state !== "handed_to_bank_app" || order.bankLink !== null) throw new ApiFailure("conflict", "this bill already has its payment order");
      await client.query("COMMIT");
      return { bill, order }; // unfinished: the bank did not answer last time; retry the same order id
    }
    if (bill.stage !== "to_pay") throw new ApiFailure("not_allowed", `this bill is ${bill.stage}: it is paid only once every approval is given`);
    const live = await client.query<{ verdict: string }>("SELECT verdict FROM approval WHERE bill_id = $1 AND entity_id = ANY($2::text[]) AND reset = false", [billId, s.entityIds]);
    if (!live.rows.some((a) => a.verdict === "approved") || live.rows.some((a) => a.verdict === "rejected")) {
      throw new ApiFailure("not_allowed", "this bill has no live approval: it is not paid");
    }
    const from = bill.bank_accounts[0];
    if (from === undefined) throw new ApiFailure("not_allowed", "this entity has no bank account to pay from");
    await requireBillApprovalGuards({ billId, organisationId: s.organisationId, session: s, db: client });
    const reference = bill.reference ?? bill.number;
    const inserted = await client
      .query(
        `INSERT INTO payment_order (id, entity_id, bill_id, from_iban, to_iban, reference, amount_cents, amount_currency, state, created_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'handed_to_bank_app', $9, $10) RETURNING *`,
        [newId("payment_order"), bill.entity_id, billId, from.iban, bill.iban, reference, bill.total_cents, bill.total_currency, s.personId, ctx.ports.clock.now()],
      )
      .catch((e: unknown) => {
        if ((e as { code?: string }).code === "23505") throw new ApiFailure("conflict", "this bill already has its payment order");
        throw e;
      });
    await client.query("COMMIT");
    return { bill, order: orderOf(inserted.rows[0]) };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  }
}

async function handToBankVersion1(client: pg.PoolClient, ctx: UseCaseContext, bill: BillRow, order: Order, log: PayLog): Promise<Answer> {
  const sent = { idempotencyKey: order.id, fromIban: order.fromIban, toIban: order.toIban, beneficiary: bill.supplier, amount: order.amount, reference: order.reference };
  let answer: Awaited<ReturnType<typeof ctx.ports.bank.createPayment>>;
  try {
    answer = await ctx.ports.bank.createPayment(sent);
  } catch (e) {
    log(`createPaymentOrder ${order.id}: the bank did not answer, the order stays unfinished for a retry: ${e instanceof Error ? e.message : String(e)}`);
    throw new ApiFailure("upstream_down", "the bank did not answer; Pay again to retry the same payment");
  }
  if (answer.kind === "bank_link" && !/^https:\/\//i.test(answer.url)) answer = { kind: "refused", why: `the bank's link is not https: ${answer.url.slice(0, 80)}` };
  if (answer.kind === "bank_link") {
    const done = await client.query("UPDATE payment_order SET bank_link = $2 WHERE id = $1 RETURNING *", [order.id, answer.url]);
    return { paymentOrder: orderOf(done.rows[0]), handOff: { kind: "bank_link", url: answer.url } };
  }
  log(`createPaymentOrder ${order.id}: the bank refused the payment, the details to copy are shown: ${answer.why}`);
  const done = await client.query("UPDATE payment_order SET state = 'refused_by_bank' WHERE id = $1 RETURNING *", [order.id]);
  const copy = { kind: "copy_details" as const, beneficiary: bill.supplier, iban: order.toIban, reference: order.reference, amount: order.amount };
  return { paymentOrder: orderOf(done.rows[0]), handOff: copy };
}

/** A payment_order row → the contract's PaymentOrder, parsed (never cast). */
function orderOf(row: Record<string, unknown> | undefined): Order {
  if (row === undefined) throw new ApiFailure("internal", "payment_order: the row written was not returned");
  return PaymentOrder.parse({
    id: row.id, billId: row.bill_id, fromIban: row.from_iban, toIban: row.to_iban, reference: row.reference,
    amount: { cents: Number(row.amount_cents), currency: row.amount_currency }, state: row.state, bankLink: row.bank_link,
    movementId: row.movement_id, createdBy: row.created_by,
    createdAt: brusselsDateTime(row.created_at instanceof Date ? row.created_at : new Date(String(row.created_at))),
  });
}
