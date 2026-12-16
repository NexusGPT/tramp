import { z } from "zod";
import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { MEMO_SUGGESTIONS } from "../constants.js";
import { idOf } from "../input.js";
import { loadExpense } from "../load.js";
import { counterpartyKey } from "../memo-rules.js";

export const SuggestionsQuery = z.object({ expenseId: idOf("exp") }).strict();

/**
 * GET /v1/memo-suggestions (EXP-16): up to 3 of the spender's own past memos, those written for the same supplier
 * first. Read from the person's own expenses only; nothing is sent to an AI (EXP-H8).
 */
export async function listMemoSuggestions(ctx: UseCaseContext, q: z.infer<typeof SuggestionsQuery>): Promise<{ items: Array<{ memo: string }>; rules: unknown[] }> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx).pool;
  const x = await loadExpense(db, session, q.expenseId);
  const r = await db.query<{ memo: string }>(
    `SELECT memo FROM (
       SELECT e.memo, max(CASE WHEN lower(m.counterparty) = lower($3) THEN 1 ELSE 0 END) AS same, max(m.date) AS last
       FROM expense e JOIN movement m ON m.id = e.movement_id
       WHERE e.organisation_id = $1 AND e.spender_person_id = $2 AND e.id <> $4 AND e.memo IS NOT NULL AND length(trim(e.memo)) > 0
       GROUP BY e.memo) s
     ORDER BY same DESC, last DESC, memo LIMIT ${MEMO_SUGGESTIONS}`,
    [x.organisationId, x.spenderPersonId, x.counterparty, x.id],
  );
  const rules = await db.query(
    `SELECT id, scope, text FROM memo_rule WHERE organisation_id = $1 AND person_id = $2 AND (counterparty_key = $3 OR bank_card_id = $4) ORDER BY id`,
    [x.organisationId, session.personId, counterpartyKey(x.counterparty), x.bankCardId],
  );
  return { items: r.rows, rules: rules.rows };
}
