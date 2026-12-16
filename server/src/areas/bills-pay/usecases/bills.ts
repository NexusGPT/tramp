import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { approvalsGiven, billsForPay, liveOrdersOf } from "../adapters/postgres.js";

/**
 * POST /v1/bills/{billId}/paid-elsewhere (BILL-58): a bill paid outside tramp (cash, card, another bank) is marked
 * paid with how and when; not_allowed before every approval is given (bill-pay.md:445); conflict when an order of it is
 * live (cancel it first) or it is marked already.
 */
export async function markPaidElsewhere(ctx: UseCaseContext, billId: string, body: { how: string; date: string }): Promise<Record<string, unknown>> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  if (body.date > ctx.ports.clock.today()) throw new ApiFailure("invalid", "a bill cannot be paid on a date after today", { fields: [{ path: "body/date", problem: "after today" }] });
  return withTransaction(db, async (c) => {
    const [bill] = await billsForPay(c, session, [billId], { lock: true });
    if (bill === undefined) throw new ApiFailure("internal", "billsForPay answered no row");
    if (bill.paidElsewhere) throw new ApiFailure("conflict", `bill ${bill.number} is marked paid outside tramp already`);
    if (bill.stage === "paid" || bill.stage === "rejected" || bill.stage === "archived") throw new ApiFailure("conflict", `bill ${bill.number} is ${bill.stage}`);
    // bill-pay.md:445: not_allowed before every approval is given (the same rule as Pay)
    if (bill.stage !== "to_pay" || !(await approvalsGiven(c, bill.id, session.entityIds))) {
      throw new ApiFailure("not_allowed", `bill ${bill.number} is ${bill.stage}: it is marked paid only once every approval is given`);
    }
    if ((await liveOrdersOf(c, bill.id)) > 0) throw new ApiFailure("conflict", `bill ${bill.number} has a live payment order: cancel it first`);
    await c.query("UPDATE bill SET paid_elsewhere_at = $2::date, paid_elsewhere_how = $3, stage = 'paid' WHERE id = $1", [bill.id, body.date, body.how]);
    return { id: bill.id, bill: { id: bill.id, stage: "paid", paidElsewhereAt: body.date, paidElsewhereHow: body.how } };
  });
}

/** DELETE /v1/bills/{billId} (markUnpaid, the route table's path): undoes a "paid outside tramp" mark, nothing else. */
export async function markUnpaid(ctx: UseCaseContext, billId: string): Promise<Record<string, unknown>> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  return withTransaction(db, async (c) => {
    const [bill] = await billsForPay(c, session, [billId], { lock: true });
    if (bill === undefined) throw new ApiFailure("internal", "billsForPay answered no row");
    if (!bill.paidElsewhere) throw new ApiFailure("conflict", `bill ${bill.number} is not marked paid outside tramp: only that mark is undone here`);
    const stage = (await approvalsGiven(c, bill.id, session.entityIds)) ? "to_pay" : "to_approve";
    await c.query("UPDATE bill SET paid_elsewhere_at = NULL, paid_elsewhere_how = NULL, stage = $2 WHERE id = $1", [bill.id, stage]);
    return { id: bill.id, bill: { id: bill.id, stage, paidElsewhereAt: null, paidElsewhereHow: null } };
  });
}
