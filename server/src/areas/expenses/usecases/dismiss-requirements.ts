import { z } from "zod";
import { dbOf, notFound, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { refusalOf } from "../approval.js";
import { idOf } from "../input.js";
import { loadExpense } from "../load.js";
import { requirementsOf, saveRequirements, setRequirement } from "../requirements.js";
import { expenseView } from "../view.js";

export const DismissBody = z.object({ requirementIds: z.array(idOf("rq")).min(1).max(10) }).strict();

/** POST /v1/expenses/{expenseId}/dismiss: a reviewer waives requirements, for good (section 7); never on one's own. */
export async function dismissRequirements(ctx: UseCaseContext, expenseId: string, body: z.infer<typeof DismissBody>): Promise<Record<string, unknown>> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  await withTransaction(db, async (c) => {
    const x = await loadExpense(c, session, expenseId, true);
    const refusal = refusalOf(session, x);
    if (refusal !== null) throw new ApiFailure("not_allowed", refusal);
    await saveRequirements(c, x, await requirementsOf(c, x));
    const rows = await c.query<{ id: string; kind: "receipt" | "memo" | "attendees" | "structured_file" }>(`SELECT id, kind FROM requirement WHERE expense_id = $1 AND id = ANY($2::text[])`, [x.id, body.requirementIds]);
    if (rows.rows.length !== new Set(body.requirementIds).size) throw notFound();
    for (const r of rows.rows) await setRequirement(c, x, r.kind, "dismissed", session.personId);
  });
  return expenseView(db.pool, await loadExpense(db.pool, session, expenseId));
}
