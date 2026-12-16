import { z } from "zod";
import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { visibleArgs, visibleSql } from "../db.js";
import { QueryBool } from "../input.js";
import { FACTS_SELECT } from "../load.js";
import type { ExpenseFacts } from "../load.js";
import { missingOf, requirementsOf } from "../requirements.js";
import { movementOf } from "../view.js";

export const MissingQuery = z.object({ mine: QueryBool.optional() }).strict();

/** GET /v1/expenses/missing (W4): the open expenses the caller may read that still miss something, and what. */
export async function listMissingItems(ctx: UseCaseContext, q: z.infer<typeof MissingQuery>): Promise<{ items: unknown[] }> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx).pool;
  const r = await db.query<ExpenseFacts>(
    `${FACTS_SELECT} WHERE ${visibleSql({ org: 1, entities: 2, me: 3, all: 4 })} AND ($5::boolean IS NOT TRUE OR e.spender_person_id = $3)
       AND e.state IN ('to_complete', 'changes_requested', 'submitted') ORDER BY m.date DESC, e.id DESC LIMIT 500`,
    [...visibleArgs(session), q.mine ?? null],
  );
  const items: unknown[] = [];
  for (const x of r.rows) {
    const missing = missingOf(await requirementsOf(db, x));
    if (missing.length > 0) items.push({ expenseId: x.id, spenderPersonId: x.spenderPersonId, state: x.state, movement: await movementOf(x), missing });
  }
  return { items };
}
