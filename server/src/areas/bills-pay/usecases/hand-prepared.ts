import type { JobContext, RunTime } from "../../../jobs/context.js";
import type { Session } from "../../../ports/index.js";
import { BankNoAnswer } from "../adapters/bank.js";
import type { OrderRow } from "../adapters/postgres.js";
import { orderById, preparedDue, setOrder } from "../adapters/postgres.js";
import { orderStillPayable } from "./payable.js";
import { moveOrder } from "./release.js";

/**
 * bills-pay.hand-prepared, daily: an order dated later (a part, a run released for a later date) is handed to the bank
 * on its date, one call per order, its id the idempotency key. Before that, its bill is checked AGAIN on its locked row,
 * in the name of the person who made the order (BILL-59: a bill held, its supplier held, its approvals reset, a guard
 * refusing, or a maker who lost access): such an order is not sent and keeps waiting, the reason on its row; it goes
 * on a later day once nothing stops it. An order waiting for its release is never touched here.
 */
export async function handPrepared(ctx: JobContext, time: RunTime): Promise<{ due: number; handed: number; waiting: string[]; failed: string[] }> {
  const due = await preparedDue(ctx.db.pool, time.today);
  let handed = 0;
  const waiting: string[] = [];
  const failed: string[] = [];
  for (const candidate of due) {
    const checked = await checkDue(ctx, candidate.id, time.today);
    if (checked.kind === "skip") continue;
    if (checked.kind === "wait") {
      waiting.push(`${candidate.id}: ${checked.why}`);
      continue;
    }
    const { order, session } = checked;
    try {
      const moved = await moveOrder({ q: ctx.db.pool, ports: ctx.ports, log: (line) => ctx.log("warn", "bills-pay.hand-prepared", { line }) }, session, order, time.today);
      if (moved.order.state === "handed_to_bank_app") handed += 1;
    } catch (e) {
      failed.push(`${order.id}: ${e instanceof BankNoAnswer ? "no answer from the bank" : e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { due: due.length, handed, waiting, failed };
}

type Checked = { kind: "skip" } | { kind: "wait"; why: string } | { kind: "go"; order: OrderRow; session: Session };

async function checkDue(ctx: JobContext, orderId: string, today: string): Promise<Checked> {
  const client = await ctx.db.pool.connect();
  try {
    await client.query("BEGIN");
    try {
      const order = await orderById(client, orderId, true);
      if (order === null || order.state !== "prepared" || order.releaseState === "waiting" || (order.requestedDate ?? today) > today || order.billId === null) {
        await client.query("ROLLBACK");
        return { kind: "skip" };
      }
      const still = await orderStillPayable(client, order);
      if ("why" in still) await setOrder(client, order.id, { failureText: `waits: ${still.why}`.slice(0, 500) });
      await client.query("COMMIT");
      return "why" in still ? { kind: "wait", why: still.why } : { kind: "go", order, session: still.session };
    } catch (e) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw e;
    }
  } finally {
    client.release();
  }
}
