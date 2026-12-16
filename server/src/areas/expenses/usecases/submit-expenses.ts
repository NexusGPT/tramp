import { z } from "zod";
import { appendEvent, dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { approvalsPort } from "../approval.js";
import { recheck } from "../checks.js";
import { idOf } from "../input.js";
import { findExpense, requireVisible } from "../load.js";
import { paymentMoney } from "../money.js";
import { missingOf, publishedFor, requirementsOf, saveRequirements } from "../requirements.js";

export const SubmitBody = z.object({ expenseIds: z.array(idOf("exp")).min(1).max(200) }).strict();

/**
 * POST /v1/expenses/submit: the spender sends complete expenses to review. Each is checked against the published
 * policy of its entity at that moment (EXP-43, EXP-45: a draft changes nothing), and its approval flow is opened when
 * approvals.md is there. A row with missing items stays, with what it misses.
 */
export async function submitExpenses(ctx: UseCaseContext, body: z.infer<typeof SubmitBody>): Promise<{ submitted: string[]; refused: unknown[] }> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  await requireVisible(db.pool, session, body.expenseIds);
  const submitted: string[] = [];
  const refused: unknown[] = [];
  for (const id of [...new Set(body.expenseIds)]) {
    const outcome = await withTransaction(db, async (c) => {
      const x = await findExpense(c, session, id, true);
      if (x === null || x.spenderPersonId !== session.personId) return { expenseId: id, reason: "not your expense", missing: [] };
      if (x.state !== "to_complete" && x.state !== "changes_requested") return { expenseId: id, reason: `already ${x.state.replace("_", " ")}`, missing: [] };
      const policy = await publishedFor(c, x);
      const reqs = await requirementsOf(c, x, policy);
      await saveRequirements(c, x, reqs);
      const missing = missingOf(reqs);
      if (missing.length > 0) return { expenseId: id, reason: "items are missing", missing };
      const card = x.bankCardId === null ? null : (await c.query<{ last4: string }>(`SELECT last4 FROM bank_card WHERE id = $1`, [x.bankCardId])).rows[0]?.last4 ?? null;
      await c.query(`UPDATE expense SET state = 'submitted', submitted_at = $2 WHERE id = $1`, [x.id, ctx.ports.clock.now()]);
      await recheck(c, x, policy, card);
      await approvalsPort()?.submit({ session, subjectType: "expense", subjectId: x.id, entityId: x.entityId, amount: paymentMoney(x) });
      return null;
    });
    if (outcome === null) {
      submitted.push(id);
      await appendEvent(db, { organisationId: session.organisationId, personId: session.personId, action: "submitExpenses", recordId: id, at: ctx.ports.clock.now() });
    } else refused.push(outcome);
  }
  if (submitted.length === 0 && refused.length === 0) throw new ApiFailure("invalid", "no expense to submit");
  return { submitted, refused };
}
