import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { BankNoAnswer } from "../adapters/bank.js";
import type { Db, OrderRow } from "../adapters/postgres.js";
import { amountToPayOf, billsForPay, insertOrder, liveOrdersOf, orderById } from "../adapters/postgres.js";
import { checkParts, checkRequestedDate, startsToday } from "../domain.js";
import { requirePayable } from "./payable.js";
import type { OrderHandOff } from "./release.js";
import { moveOrder, releaseNeeded } from "./release.js";

/** Advisory-lock namespace of "one Pay of a bill at a time" (version 1's value: one Pay across instances). */
export const PAY_LOCK_SPACE = 7301;

export interface PayBody {
  parts?: Array<{ amount: { cents: number; currency: string }; date: string }>;
  instant?: boolean;
  tellSupplier?: boolean;
  requestedDate?: string;
}

/**
 * Pay one bill on the version 2 stores (payment_order v2 columns + payment_order_bill): the whole amount to pay or
 * up to PARTIAL_PAYMENTS_MAX parts, standard or Instant, today or a later date, through the release step when a
 * release policy covers the entity. Order of work, ledger before effect:
 * one Pay per bill (advisory lock) → in ONE transaction: lock the bill, requirePayable (supplier status, holds, live
 * approvals, the paying account of the bill's currency, every bill approval guard), check the parts against the amount
 * left, write every order → COMMIT → only then the release flow or the bank call per order.
 */
export async function payBill(ctx: UseCaseContext, billId: string, body: PayBody, log: (line: string) => void): Promise<{ orders: Array<{ order: OrderRow; handOff: OrderHandOff }> }> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const today = ctx.ports.clock.today();
  if (body.requestedDate !== undefined) checkRequestedDate(body.requestedDate, today);

  const client = await db.pool.connect();
  let broken = false;
  let unlocked = false;
  let released = false;
  const unlock = async (): Promise<void> => {
    unlocked = true;
    await client.query("SELECT pg_advisory_unlock($1, hashtext($2))", [PAY_LOCK_SPACE, billId]).catch((e: unknown) => ((broken = true), log(`payBill ${billId}: unlock failed: ${String(e)}`)));
  };
  let written: OrderRow[] = [];
  try {
    const lock = await client.query<{ ok: boolean }>("SELECT pg_try_advisory_lock($1, hashtext($2)) AS ok", [PAY_LOCK_SPACE, billId]);
    if (lock.rows[0]?.ok !== true) throw new ApiFailure("conflict", "a payment of this bill is being created");
    try {
      await client.query("BEGIN");
      try {
        const [bill] = await billsForPay(client, session, [billId], { lock: true });
        if (bill === undefined) throw new ApiFailure("internal", "billsForPay answered no row");
        await requirePayable({ q: client, session, bill, holdCode: "not_allowed" });
        const retry = Object.keys(body).length === 0 ? await unfinishedOf(client, bill.id) : null;
        if (retry !== null) {
          // the bank did not answer this Pay's order last time: the SAME id goes again (the bank replays it), under this lock
          written = [retry];
          await client.query("COMMIT");
          return { orders: [await moveOrder({ q: client, ports: ctx.ports, log }, session, retry, today).catch(noAnswer)] };
        }
        const amountToPay = await amountToPayOf(client, bill);
        const already = await liveOrdersOf(client, bill.id);
        const parts = body.parts ?? [{ amount: { cents: amountToPay - already, currency: bill.currency }, date: body.requestedDate ?? today }];
        if (body.parts === undefined && already > 0) throw new ApiFailure("conflict", "this bill already has its payment order");
        if (amountToPay - already <= 0) throw new ApiFailure("conflict", "nothing is left to pay on this bill");
        checkParts({ parts, currency: bill.currency, amountToPay, already, today });

        const release = await releaseNeeded(client, session.organisationId, bill.entityId);
        for (const [i, p] of parts.entries()) {
          written.push(
            await insertOrder(client, {
              entityId: bill.entityId, billId: bill.id, fromIban: bill.fromIban!, toIban: bill.iban, reference: bill.reference, amount: p.amount,
              state: startsToday(p.date, today) ? "draft" : "prepared", releaseState: release ? "waiting" : "not_needed",
              requestedDate: body.parts === undefined && body.requestedDate === undefined ? null : p.date, instant: body.instant === true,
              tellSupplier: body.tellSupplier === true, batchId: null, partIndex: body.parts === undefined ? null : i + 1, replacesId: null,
              createdBy: session.personId, createdAt: ctx.ports.clock.now(),
            }),
          );
        }
        await client.query("COMMIT");
      } catch (error) {
        written = [];
        await client.query("ROLLBACK").catch((e: unknown) => log(`payBill ${billId}: rollback failed: ${String(e)}`));
        throw error;
      }
      const out: Array<{ order: OrderRow; handOff: OrderHandOff }> = [];
      if (written.some((o) => o.releaseState === "waiting")) {
        // the orders wait for their release: committed and live, so no second Pay of this bill passes. The approvals
        // part takes connections of its own (approved at once, its after-commit step sends the order), so this Pay
        // gives its lock and its connection back first: it never holds one while waiting for another
        await unlock();
        client.release(broken);
        released = true;
        for (const order of written) out.push(await moveOrder({ q: db.pool, ports: ctx.ports, log }, session, order, today).catch(noAnswer));
        return { orders: out };
      }
      // to the bank under this Pay's lock, every write on its one connection
      for (const order of written) out.push(await moveOrder({ q: client, ports: ctx.ports, log }, session, order, today).catch(noAnswer));
      return { orders: out };
    } finally {
      if (!unlocked) await unlock();
    }
  } finally {
    if (!released) client.release(broken);
  }
}

/** Only a bank that did not answer is upstream_down; an error after its answer stays an error (the order stays marked). */
const noAnswer = (e: unknown): never => {
  if (e instanceof BankNoAnswer) throw new ApiFailure("upstream_down", "the bank did not answer; Pay again to retry the same payment");
  throw e;
};

/**
 * This bill's own Pay order the bank did not answer (failure_code no_answer, set by adapters/bank.ts): never an order
 * of a run (a run's order goes to the bank only through its release) and never one waiting for its release.
 */
async function unfinishedOf(db: Db, billId: string): Promise<OrderRow | null> {
  const r = await db.query<{ id: string }>(
    `SELECT id FROM payment_order WHERE bill_id = $1 AND batch_id IS NULL AND state = 'draft' AND release_state <> 'waiting'
       AND bank_link IS NULL AND failure_code = 'no_answer' ORDER BY created_at LIMIT 1`,
    [billId],
  );
  return r.rows[0] === undefined ? null : orderById(db, r.rows[0].id);
}
