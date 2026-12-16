import { z } from "zod";
import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { approvalsPort } from "../approval.js";
import { loadExpense } from "../load.js";
import { paymentMoney } from "../money.js";
import { requirementsOf, setRequirement } from "../requirements.js";
import { expenseView } from "../view.js";

export const NoReceiptBody = z.object({ reason: z.enum(["lost", "never_given", "cancelled", "other"]), note: z.string().max(500).nullable().default(null) }).strict();

/**
 * PUT /v1/expenses/{expenseId}/no-receipt (EXP-27): the spender says there is no receipt. The receipt requirement
 * becomes `declared`, so no reminder asks for it again; the exception goes to approvals.md when it is there.
 */
export async function declareNoReceipt(ctx: UseCaseContext, expenseId: string, body: z.infer<typeof NoReceiptBody>): Promise<Record<string, unknown>> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  await withTransaction(db, async (c) => {
    const x = await loadExpense(c, session, expenseId, true);
    if (x.spenderPersonId !== session.personId) throw new ApiFailure("not_allowed", "only the person who paid says there is no receipt");
    const receipt = (await requirementsOf(c, x)).find((r) => r.kind === "receipt");
    if (receipt?.state === "met") throw new ApiFailure("conflict", "a receipt is already on this expense");
    if (receipt?.state === "declared") return;
    await setRequirement(c, x, "receipt", "declared", session.personId);
    await approvalsPort()?.submit({ session, subjectType: "expense_exception", subjectId: x.id, entityId: x.entityId, amount: paymentMoney(x) });
  });
  return { ...(await expenseView(db.pool, await loadExpense(db.pool, session, expenseId))), noReceipt: { reason: body.reason, note: body.note } };
}
