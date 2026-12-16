import { z } from "zod";
import { appendEvent, dbOf, notFound, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { approveOne } from "../approval.js";
import { idOf } from "../input.js";
import { findExpense, requireVisible } from "../load.js";

export const ApproveManyBody = z
  .object({ expenseIds: z.array(idOf("exp")).min(1).max(200).optional(), groupKey: z.string().min(1).max(200).optional() })
  .strict()
  .refine((b) => (b.expenseIds === undefined) !== (b.groupKey === undefined), { message: "send expenseIds or groupKey, one of them" });

/**
 * POST /v1/expenses/approve (EXP-36): each expense is approved alone, in its own transaction, and writes its own
 * approval row in the event log; a row that cannot be approved (one's own, not waiting, out of reach) says why.
 * `groupKey` is a group of the review list: a spender's submitted expenses (`person:<per_id>`).
 */
export async function approveExpenses(ctx: UseCaseContext, body: z.infer<typeof ApproveManyBody>): Promise<{ items: unknown[] }> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  let ids = body.expenseIds ?? [];
  if (body.groupKey !== undefined) {
    const person = /^person:(per_[0-9a-z]{6,40})$/.exec(body.groupKey)?.[1];
    if (person === undefined) throw new ApiFailure("invalid", "groupKey is person:<per_id>", { fields: [{ path: "body.groupKey", problem: "unknown group" }] });
    const known = await db.pool.query(`SELECT 1 FROM person WHERE id = $1 AND organisation_id = $2`, [person, session.organisationId]);
    if (known.rows.length === 0) throw notFound();
    const r = await db.pool.query<{ id: string }>(`SELECT id FROM expense WHERE organisation_id = $1 AND spender_person_id = $2 AND state = 'submitted' ORDER BY id`, [session.organisationId, person]);
    ids = r.rows.map((x) => x.id);
  }
  await requireVisible(db.pool, session, ids);
  const items: unknown[] = [];
  for (const id of [...new Set(ids)]) {
    try {
      await withTransaction(db, async (c) => {
        const x = await findExpense(c, session, id, true);
        if (x === null) throw new ApiFailure("not_found", "no such record");
        await approveOne(c, session, x);
      });
      await appendEvent(db, { organisationId: session.organisationId, personId: session.personId, action: "approveExpenses", recordId: id, at: ctx.ports.clock.now() });
      items.push({ expenseId: id, outcome: "approved" });
    } catch (error) {
      if (!(error instanceof ApiFailure) || error.code === "internal") throw error;
      items.push({ expenseId: id, outcome: "refused", code: error.code, reason: error.message });
    }
  }
  return { items };
}
