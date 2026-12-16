import { z } from "zod";
import { dbOf, notFound, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { seesAll } from "../db.js";
import { idOf } from "../input.js";
import { loadExpense } from "../load.js";
import { saveMemoRule } from "../memo-rules.js";
import { requirementsOf, saveRequirements } from "../requirements.js";
import { expenseView } from "../view.js";

export const UpdateBody = z
  .object({
    memo: z.string().max(1000).nullable().optional(),
    memoScope: z.enum(["once", "supplier", "card", "supplier_and_card"]).optional(),
    attendeeIds: z.array(idOf("att")).max(100).optional(),
    codings: z.array(z.object({ field: z.string().min(1), value: z.string().nullable() }).strict()).max(50).optional(),
  })
  .strict()
  .refine((b) => b.memoScope === undefined || typeof b.memo === "string", { message: "a recurring memo needs its text", path: ["memoScope"] });

/**
 * PATCH /v1/expenses/{expenseId}: the spender's memo (once, or recurring by supplier and card: EXP-16) and attendees;
 * the accounting fields by the spender or a reviewer. Once synced, the accounting fields are locked (EXP-H12:
 * `conflict`) and any other change marks the expense changed after sync.
 */
export async function updateExpense(ctx: UseCaseContext, expenseId: string, body: z.infer<typeof UpdateBody>): Promise<Record<string, unknown>> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const memoRule = await withTransaction(db, async (c) => {
    const x = await loadExpense(c, session, expenseId, true);
    const own = x.spenderPersonId === session.personId;
    if (body.codings !== undefined) {
      if (x.syncedAt !== null) throw new ApiFailure("conflict", "this expense is in the accounting software: its accounting fields are locked");
      if (!own && !seesAll(session)) throw new ApiFailure("not_allowed", "only the spender or a reviewer codes an expense");
      throw new ApiFailure("not_built", "an expense's accounting fields are written through accounting-coding.md (svc-coding: a coding write port)");
    }
    if (!own) throw new ApiFailure("not_allowed", "only the person who paid changes the memo or the attendees");
    if (x.state === "closed" || x.state === "rejected") throw new ApiFailure("conflict", `this expense is ${x.state}`);
    let rule: { id: string } | null = null;
    if (body.memo !== undefined) {
      await c.query(`UPDATE expense SET memo = $2, memo_source = CASE WHEN $2::text IS NULL THEN NULL ELSE 'person' END WHERE id = $1`, [x.id, body.memo]);
      if (body.memoScope !== undefined && body.memoScope !== "once" && body.memo !== null) rule = await saveMemoRule(c, x, body.memo, body.memoScope);
    }
    if (body.attendeeIds !== undefined) {
      const known = await c.query(`SELECT id FROM attendee WHERE organisation_id = $1 AND id = ANY($2::text[])`, [x.organisationId, body.attendeeIds]);
      if (known.rows.length !== new Set(body.attendeeIds).size) throw notFound();
      await c.query(`DELETE FROM expense_attendee WHERE expense_id = $1 AND organisation_id = $2`, [x.id, x.organisationId]);
      for (const a of new Set(body.attendeeIds)) {
        await c.query(`INSERT INTO expense_attendee (organisation_id, entity_id, expense_id, attendee_id) VALUES ($1, $2, $3, $4)`, [x.organisationId, x.entityId, x.id, a]);
      }
    }
    if (x.syncedAt !== null) await c.query(`UPDATE expense SET changed_after_sync = true WHERE id = $1`, [x.id]);
    const fresh = await loadExpense(c, session, expenseId);
    await saveRequirements(c, fresh, await requirementsOf(c, fresh));
    return rule;
  });
  const db2 = db.pool;
  return { ...(await expenseView(db2, await loadExpense(db2, session, expenseId))), memoRule };
}
