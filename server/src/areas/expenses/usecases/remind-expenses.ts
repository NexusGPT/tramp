import { z } from "zod";
import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { visibleArgs, visibleSql } from "../db.js";
import { idOf } from "../input.js";
import { FACTS_SELECT, requireVisible } from "../load.js";
import type { ExpenseFacts } from "../load.js";
import { missingWords, sendNotice } from "../notices.js";
import { missingOf, requirementsOf } from "../requirements.js";

export const RemindBody = z
  .object({ expenseIds: z.array(idOf("exp")).min(1).max(500).optional(), all: z.literal(true).optional() })
  .strict()
  .refine((b) => (b.expenseIds === undefined) !== (b.all === undefined), { message: "send expenseIds or all: true, one of them" });

/**
 * POST /v1/expenses/remind: a reviewer reminds spenders of what is missing now. EXP_MANUAL_REMINDER_PER_DAY: one per
 * expense and day; a second one the same day is skipped with "already reminded today". Nothing missing: skipped.
 */
export async function remindExpenses(ctx: UseCaseContext, body: z.infer<typeof RemindBody>): Promise<{ sent: number; skipped: unknown[] }> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx).pool;
  if (body.expenseIds !== undefined) await requireVisible(db, session, body.expenseIds);
  const r = await db.query<ExpenseFacts>(
    `${FACTS_SELECT} WHERE ${visibleSql({ org: 1, entities: 2, me: 3, all: 4 })} AND e.state IN ('to_complete', 'changes_requested')
       AND ($5::text[] IS NULL OR e.id = ANY($5::text[])) ORDER BY e.id LIMIT 1000`,
    [...visibleArgs(session), body.expenseIds ?? null],
  );
  const today = ctx.ports.clock.today();
  let sent = 0;
  const skipped: unknown[] = [];
  for (const x of r.rows) {
    const missing = missingOf(await requirementsOf(db, x));
    if (missing.length === 0) {
      skipped.push({ expenseId: x.id, reason: "nothing is missing" });
      continue;
    }
    const created = await sendNotice(db, ctx.ports.clock.now(), {
      organisationId: x.organisationId, entityId: x.entityId, recipientPersonId: x.spenderPersonId, kind: "expense_reminder",
      expenseId: x.id, movementId: x.movementId, facts: { missing: missingWords(missing), missingKinds: missing }, dedupeKey: `expense:${x.id}:manual:${today}`,
    });
    if (created) sent++;
    else skipped.push({ expenseId: x.id, reason: "already reminded today" });
  }
  return { sent, skipped };
}
