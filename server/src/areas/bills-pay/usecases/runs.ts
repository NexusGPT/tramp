import { dbOf, notFound, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import type { BatchRow, OrderRow } from "../adapters/postgres.js";
import { BankNoAnswer } from "../adapters/bank.js";
import {
  amountToPayOf, attachToRun, billsForPay, claimRelease, insertOrder, insertRun, liveOrdersOf, ordersByIds, ordersOfBatch, removeFromRun, runById, setOrder,
} from "../adapters/postgres.js";
import { checkRequestedDate, startsToday } from "../domain.js";
import { requirePayable } from "./payable.js";
import type { OrderHandOff } from "./release.js";
import { moveOrder, releaseNeeded } from "./release.js";

type Log = (line: string) => void;

/**
 * POST /v1/payment-runs (BILL-54): a run of one entity's orders. Each bill named gets one draft order of its whole
 * amount left to pay; each order named joins the run. Refused as a whole (conflict) when one bill is held, its supplier
 * is on hold, or it already has a live order (HR-BILL-03): no order is written then. Nothing goes to the bank here.
 */
export async function createPaymentRun(ctx: UseCaseContext, body: { name: string; billIds?: string[]; orderIds?: string[] }): Promise<{ id: string; run: BatchRow; orders: OrderRow[] }> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const billIds = [...new Set(body.billIds ?? [])];
  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    try {
      const bills = billIds.length > 0 ? await billsForPay(client, session, billIds, { lock: true }) : [];
      const joining = body.orderIds && body.orderIds.length > 0 ? await ordersByIds(client, session, body.orderIds, true) : [];
      if (joining.length !== new Set(body.orderIds ?? []).size) throw notFound();
      const entities = new Set([...bills.map((b) => b.entityId), ...joining.map((o) => o.entityId)]);
      if (entities.size !== 1) throw new ApiFailure("invalid", "a run pays from one entity: its bills and orders must all belong to the same entity", { fields: [{ path: "body", problem: "several entities" }] });
      for (const bill of bills) {
        await requirePayable({ q: client, session, bill, holdCode: "conflict" });
        if ((await liveOrdersOf(client, bill.id)) > 0) throw new ApiFailure("conflict", `bill ${bill.number} already has a payment order`);
        if ((await amountToPayOf(client, bill)) <= 0) throw new ApiFailure("conflict", `nothing is left to pay on bill ${bill.number}`);
      }
      for (const o of joining) {
        if (o.batchId !== null || !["draft", "prepared"].includes(o.state)) throw new ApiFailure("conflict", `order ${o.id} is ${o.state}${o.batchId ? ` in run ${o.batchId}` : ""}: it cannot join a run`);
      }
      const entityId = [...entities][0]!;
      const payingAccount = bills[0]?.fromIban ?? joining[0]?.fromIban ?? null;
      if (payingAccount === null) throw new ApiFailure("not_allowed", "this entity has no bank account to pay from");
      const run = await insertRun(client, { organisationId: session.organisationId, entityId, name: body.name, runDate: ctx.ports.clock.today(), payingAccount, builtBy: session.personId });
      for (const bill of bills) {
        const left = (await amountToPayOf(client, bill)) - (await liveOrdersOf(client, bill.id));
        await insertOrder(client, {
          entityId, billId: bill.id, fromIban: payingAccount, toIban: bill.iban, reference: bill.reference, amount: { cents: left, currency: bill.currency },
          state: "draft", releaseState: "not_needed", requestedDate: null, instant: false, tellSupplier: false, batchId: run.id, partIndex: null,
          replacesId: null, createdBy: session.personId, createdAt: ctx.ports.clock.now(),
        });
      }
      if (joining.length > 0 && (await attachToRun(client, joining.map((o) => o.id), run.id)) !== joining.length) throw new ApiFailure("conflict", "an order joined another run meanwhile");
      const orders = await ordersOfBatch(client, run.id);
      await client.query("COMMIT");
      return { id: run.id, run, orders };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    }
  } finally {
    client.release();
  }
}

/**
 * POST /v1/payment-runs/{batchId}/release: once only (HR-BILL-01). The run is claimed open → handed_to_bank_app in ONE
 * conditional update, its orders take the requested date (BILL-53: not before today) and the Instant choice (BILL-61),
 * and the transaction commits BEFORE any bank call: a second tap finds the run claimed and answers conflict. Then each
 * order goes through its release step (BILL-51) or to the bank, one call per order (the bank link for runs is unproven,
 * bill-pay.md section 11). Each bill is checked AGAIN at release, on its locked row (BILL-59): a bill held, its supplier
 * held, its approvals reset or a guard refusing since the run was built → its order leaves the run, unsent, with the
 * reason. Outcomes per order: the bank's answer; no answer (BankNoAnswer: the order stays marked, a retry sends the same
 * id); an error after the bank answered (the order stays marked as possibly at the bank) → 500 once every order is tried.
 */
export async function releasePaymentRun(
  ctx: UseCaseContext,
  batchId: string,
  body: { requestedDate: string; instant?: boolean },
  log: Log,
): Promise<{ id: string; run: BatchRow; orders: Array<{ order: OrderRow; handOff: Moved["handOff"] | { kind: "removed"; why: string } }>; handedToBank: number }> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const today = ctx.ports.clock.today();
  checkRequestedDate(body.requestedDate, today);
  const client = await db.pool.connect();
  let run: BatchRow | null;
  let orders: OrderRow[];
  const removed: Array<{ order: OrderRow; handOff: { kind: "removed"; why: string } }> = [];
  try {
    await client.query("BEGIN");
    try {
      run = await claimRelease(client, session, batchId);
      if (run === null) {
        const exists = await runById(client, session, batchId);
        if (exists === null) throw notFound();
        throw new ApiFailure("conflict", exists.state === "open" ? "this is not a run of bills" : "this run is already released");
      }
      const release = await releaseNeeded(client, session.organisationId, run.entityId);
      orders = [];
      for (const o of await ordersOfBatch(client, batchId)) {
        if (!["draft", "prepared"].includes(o.state)) continue;
        if (o.billId !== null) {
          const [bill] = await billsForPay(client, session, [o.billId], { lock: true });
          try {
            await requirePayable({ q: client, session, bill: bill!, holdCode: "conflict" });
          } catch (e) {
            if (!(e instanceof ApiFailure) || e.code === "internal") throw e;
            removed.push({ order: await removeFromRun(client, o.id, `removed from run ${batchId} at release: ${e.message}`), handOff: { kind: "removed", why: e.message } });
            continue;
          }
        }
        orders.push(
          await setOrder(client, o.id, {
            requestedDate: body.requestedDate,
            instant: body.instant === true,
            state: startsToday(body.requestedDate, today) ? "draft" : "prepared",
            ...(release ? { releaseState: "waiting" } : {}),
          }),
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    }
  } finally {
    client.release();
  }
  const out = await moveAll(orders, (order) => moveOrder({ q: db.pool, ports: ctx.ports, log }, session, order, today), log, `releasePaymentRun ${batchId}`);
  const handed = out.filter((o) => o.order.state === "handed_to_bank_app").length;
  return { id: run.id, run, orders: [...out, ...removed], handedToBank: handed };
}

export interface Moved {
  order: OrderRow;
  handOff: OrderHandOff | { kind: "no_answer" } | { kind: "not_recorded"; why: string };
}

/**
 * Sends each order in turn and keeps each outcome apart: the bank's answer; no answer (BankNoAnswer); an error after
 * the bank answered or before it was asked (not_recorded: the order stays as its row says, marked when the bank was
 * asked). Every order is tried; then any not_recorded answers 500, else all no answer answers 502.
 */
export async function moveAll(orders: OrderRow[], move: (o: OrderRow) => Promise<{ order: OrderRow; handOff: OrderHandOff }>, log: Log, where: string): Promise<Moved[]> {
  const out: Moved[] = [];
  for (const order of orders) {
    try {
      out.push(await move(order));
    } catch (e) {
      if (e instanceof ApiFailure && e.code === "not_built") throw e;
      const why = e instanceof Error ? e.message : String(e);
      log(`${where}: order ${order.id}: ${why}`);
      out.push(e instanceof BankNoAnswer ? { order, handOff: { kind: "no_answer" } } : { order, handOff: { kind: "not_recorded", why } });
    }
  }
  if (out.some((o) => o.handOff.kind === "not_recorded")) {
    throw new ApiFailure("internal", "tramp could not record an order's bank answer; it is kept as possibly at the bank (never cancelled): retry it");
  }
  if (out.length > 0 && out.every((o) => o.handOff.kind === "no_answer")) {
    throw new ApiFailure("upstream_down", "the bank did not answer; retry the orders: the same ids go again");
  }
  return out;
}
