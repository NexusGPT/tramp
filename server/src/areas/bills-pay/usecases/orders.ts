import { dbOf, notFound, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import type { OrderRow } from "../adapters/postgres.js";
import { amountToPayOf, billsForPay, insertOrder, liveOrdersOf, ordersByIds, replacementOf, setOrder } from "../adapters/postgres.js";
import { CANCELLABLE_STATES, RETRYABLE_STATES } from "../constants.js";
import { startsToday } from "../domain.js";
import { requirePayable } from "./payable.js";
import { moveOrder, releaseNeeded } from "./release.js";
import type { Moved } from "./runs.js";
import { moveAll } from "./runs.js";

type Log = (line: string) => void;

/**
 * POST /v1/payment-orders/retry (BILL-67): per order named,
 * - refused by the bank or failed → ONE new order of the same amount replaces it (replaces_id); the old one stays;
 * - unanswered (draft, failure_code no_answer) → the SAME order id goes again: the bank replays it, never pays twice;
 *   a draft never sent (a run not released yet) is NOT retried: it goes to the bank only through its release;
 * - anything else, or already replaced → conflict, and nothing is written for any order.
 * Both kinds pass every check of a first order on the bill's locked row (requirePayable: supplier, holds, approvals,
 * paying account, guards), and a replacement goes through the release step when a release policy covers the entity.
 */
export async function retryPaymentOrders(ctx: UseCaseContext, body: { orderIds: string[] }, log: Log): Promise<{ id: string; orders: Moved[] }> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const today = ctx.ports.clock.today();
  const client = await db.pool.connect();
  const toMove: OrderRow[] = [];
  try {
    await client.query("BEGIN");
    try {
      const orders = await ordersByIds(client, session, body.orderIds, true);
      if (orders.length !== new Set(body.orderIds).size) throw notFound();
      for (const o of orders) {
        if (o.billId === null || o.subjectType !== "bill") throw new ApiFailure("conflict", `order ${o.id} pays a ${o.subjectType}: its own area retries it`);
        const retryable = RETRYABLE_STATES.includes(o.state);
        const resend = o.state === "draft" && o.failureCode === "no_answer" && o.releaseState !== "waiting" && o.bankLink === null && startsToday(o.requestedDate, today);
        if (retryable || resend) {
          const [bill] = await billsForPay(client, session, [o.billId], { lock: true });
          if (bill === undefined) throw notFound();
          await requirePayable({ q: client, session, bill, holdCode: "conflict" });
          if (resend) {
            toMove.push(o);
            continue;
          }
          const already = await replacementOf(client, o.id);
          if (already !== null) throw new ApiFailure("conflict", `order ${o.id} is already replaced by ${already}`);
          if ((await liveOrdersOf(client, bill.id)) + o.amount.cents > (await amountToPayOf(client, bill))) {
            throw new ApiFailure("conflict", `a new order of ${o.id}'s amount would pay bill ${bill.number} above its amount to pay`);
          }
          const release = await releaseNeeded(client, session.organisationId, bill.entityId);
          const date = o.requestedDate !== null && o.requestedDate > today ? o.requestedDate : null;
          toMove.push(
            await insertOrder(client, {
              entityId: o.entityId, billId: o.billId, fromIban: bill.fromIban!, toIban: o.toIban, reference: o.reference, amount: o.amount,
              state: startsToday(date, today) ? "draft" : "prepared", releaseState: release ? "waiting" : "not_needed", requestedDate: date, instant: o.instant,
              tellSupplier: o.tellSupplier, batchId: null, partIndex: o.partIndex, replacesId: o.id, createdBy: session.personId, createdAt: ctx.ports.clock.now(),
            }),
          );
        } else {
          throw new ApiFailure("conflict", `order ${o.id} is ${o.state}${o.releaseState === "waiting" ? " and waits for its release" : ""}: nothing to retry`);
        }
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    }
  } finally {
    client.release();
  }
  const out = await moveAll(toMove, (order) => moveOrder({ q: db.pool, ports: ctx.ports, log }, session, order, today), log, "retryPaymentOrders");
  return { id: toMove[0]!.id, orders: out };
}

/**
 * POST /v1/payment-orders/{orderId}/cancel: an order nothing has reached the bank for (draft or prepared), or a
 * copy-details order a person was handed to pay by hand (the bill is payable again); never an order the bank may have.
 */
export async function cancelPaymentOrder(ctx: UseCaseContext, orderId: string): Promise<{ id: string; order: OrderRow }> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    try {
      const [o] = await ordersByIds(client, session, [orderId], true);
      if (o === undefined) throw notFound();
      // a copy-details order (handed to the person, no bank link) is cancelled here by a person; any other handed order is the bank's
      const copyDetails = o.state === "handed_to_bank_app" && o.failureCode === "copy_details" && o.bankLink === null;
      if (!copyDetails && (!CANCELLABLE_STATES.includes(o.state) || o.bankLink !== null)) throw new ApiFailure("conflict", `order ${o.id} is ${o.state}: it is with the bank and is cancelled there`);
      if (o.failureCode === "no_answer") throw new ApiFailure("conflict", `the bank did not answer for order ${o.id}: it may be at the bank; retry it to learn its state`);
      const order = await setOrder(client, o.id, { state: "cancelled", failureCode: "cancelled", failureText: `cancelled by ${session.personId}` });
      await client.query("COMMIT");
      return { id: order.id, order };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    }
  } finally {
    client.release();
  }
}
