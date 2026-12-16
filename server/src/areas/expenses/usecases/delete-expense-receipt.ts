import { dbOf, notFound, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { seesAll } from "../db.js";
import { loadExpense } from "../load.js";
import { requirementsOf, saveRequirements } from "../requirements.js";
import { expenseView } from "../view.js";

/**
 * DELETE /v1/expenses/{expenseId}/receipts/{documentId}: takes a receipt off the expense (its pair goes; the stored
 * document stays, unpaired). A signed declaration is proof and never leaves (EXP-H10: `conflict`).
 */
export async function deleteExpenseReceipt(ctx: UseCaseContext, expenseId: string, documentId: string): Promise<Record<string, unknown>> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  await withTransaction(db, async (c) => {
    const x = await loadExpense(c, session, expenseId, true);
    if (x.spenderPersonId !== session.personId && !seesAll(session)) throw new ApiFailure("not_allowed", "only the person who paid or a reviewer removes a receipt");
    const declared = await c.query(`SELECT 1 FROM declaration WHERE document_id = $1 AND organisation_id = $2`, [documentId, x.organisationId]);
    if (declared.rows.length > 0) throw new ApiFailure("conflict", "a signed declaration stays on its expense");
    if (x.syncedAt !== null) throw new ApiFailure("conflict", "this expense is in the accounting software: its receipts stay");
    const r = await c.query(`DELETE FROM pair WHERE movement_id = $1 AND document_id = $2 AND entity_id = $3`, [x.movementId, documentId, x.entityId]);
    if ((r.rowCount ?? 0) === 0) throw notFound();
    await saveRequirements(c, x, await requirementsOf(c, x));
  });
  return expenseView(db.pool, await loadExpense(db.pool, session, expenseId));
}
