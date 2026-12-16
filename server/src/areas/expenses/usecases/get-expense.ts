import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { loadExpense } from "../load.js";
import { expenseView } from "../view.js";

/** GET /v1/expenses/{expenseId}: the expense's page (EXP-H1: another person's expense answers like a missing one). */
export async function getExpense(ctx: UseCaseContext, expenseId: string): Promise<Record<string, unknown>> {
  const db = dbOf(ctx).pool;
  return expenseView(db, await loadExpense(db, sessionOf(ctx), expenseId));
}
