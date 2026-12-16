import { V2 } from "@tramp/contracts";
import { z } from "zod";
import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { refusalOf } from "../approval.js";
import { recordId } from "../ids.js";
import { loadExpense } from "../load.js";
import { moneyText, paymentOf } from "../money.js";
import { sendNotice } from "../notices.js";
import type { ExpenseNotice } from "../notices.js";
import { newStructuredReference, showReference } from "../structured-reference.js";
import { expenseView } from "../view.js";

export const RejectBody = z
  .object({ kind: z.enum(["changes", "repayment"]), reason: z.string().min(1).max(500), amount: V2.Money.optional() })
  .strict()
  .refine((b) => b.kind !== "repayment" || b.amount !== undefined, { message: "a repayment names its amount", path: ["amount"] });

/**
 * POST /v1/expenses/{expenseId}/reject (EXP-36, EXP-37): ask the spender for changes, or ask them to pay the company
 * back. A repayment is a `repayment` of reimbursements.md (origin `movement`, the expense's payment): the company's
 * account and a structured reference to pay with; the incoming movement that carries it closes it (jobs).
 */
export async function rejectExpense(ctx: UseCaseContext, expenseId: string, body: z.infer<typeof RejectBody>): Promise<Record<string, unknown>> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const notices: ExpenseNotice[] = [];
  const repayment = await withTransaction(db, async (c) => {
    const x = await loadExpense(c, session, expenseId, true);
    const refusal = refusalOf(session, x);
    if (refusal !== null) throw new ApiFailure("not_allowed", refusal);
    if (x.state !== "submitted" && x.state !== "approved") throw new ApiFailure("conflict", `this expense is ${x.state.replace("_", " ")}`);
    const now = ctx.ports.clock.now();
    if (body.kind === "changes") {
      await c.query(`UPDATE expense SET state = 'changes_requested' WHERE id = $1`, [x.id]);
      notices.push({ organisationId: x.organisationId, entityId: x.entityId, recipientPersonId: x.spenderPersonId, kind: "expense_changes_requested", expenseId: x.id, movementId: x.movementId, facts: { reason: body.reason }, dedupeKey: `expense:${x.id}:changes:${now}` });
      return null;
    }
    // A repayment is in the payment's own currency, never another's (CORE-SEAMS-V2 "A read amount keeps its currency")
    const amount = body.amount;
    const payment = paymentOf(x);
    if (amount === undefined || amount.currency !== payment.currency) {
      throw new ApiFailure("invalid", `a repayment is in the payment's currency, ${payment.currency}`, { fields: [{ path: "body.amount.currency", problem: "another currency" }] });
    }
    if (amount.cents < 1 || amount.cents > payment.cents) {
      throw new ApiFailure("invalid", `a repayment is at most the expense's ${moneyText(payment)}`, { fields: [{ path: "body.amount", problem: "above the expense" }] });
    }
    const id = recordId("repayment");
    const ref = newStructuredReference();
    await c.query(
      `INSERT INTO repayment (id, organisation_id, entity_id, origin_type, origin_id, person_id, amount_cents, amount_currency, reason, state, structured_reference, to_iban, movement_ids, attempts)
       VALUES ($1, $2, $3, 'movement', $4, $5, $6, $7, $8, 'awaiting_payment', $9, $10, '{}', 0)`,
      [id, x.organisationId, x.entityId, x.movementId, x.spenderPersonId, amount.cents, amount.currency, body.reason, ref, x.bankAccountIban],
    );
    await c.query(`UPDATE expense SET state = 'repayment_requested' WHERE id = $1`, [x.id]);
    const shown = { id, amount, structuredReference: showReference(ref), toIban: x.bankAccountIban, state: "awaiting_payment" };
    notices.push({ organisationId: x.organisationId, entityId: x.entityId, recipientPersonId: x.spenderPersonId, kind: "expense_repayment_requested", expenseId: x.id, movementId: x.movementId, facts: { reason: body.reason, amount, structuredReference: shown.structuredReference, toIban: x.bankAccountIban }, dedupeKey: `expense:${x.id}:repayment:${id}` });
    return shown;
  });
  // after the commit: the notices part reads the expense on its own connection
  for (const n of notices) await sendNotice(db.pool, ctx.ports.clock.now(), n);
  return { ...(await expenseView(db.pool, await loadExpense(db.pool, session, expenseId))), repayment };
}
