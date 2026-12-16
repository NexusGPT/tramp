import { z } from "zod";
import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { approveOne } from "../approval.js";
import { loadExpense } from "../load.js";
import { expenseView } from "../view.js";

export const ApproveBody = z.object({ warningsShown: z.array(z.string().max(100)).max(20).default([]) }).strict();

/** POST /v1/expenses/{expenseId}/approve: `not_allowed` on one's own expense (EXP-40, EXP-H2). */
export async function approveExpense(ctx: UseCaseContext, expenseId: string, _body: z.infer<typeof ApproveBody>): Promise<Record<string, unknown>> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  await withTransaction(db, async (c) => approveOne(c, session, await loadExpense(c, session, expenseId, true)));
  return expenseView(db.pool, await loadExpense(db.pool, session, expenseId));
}
