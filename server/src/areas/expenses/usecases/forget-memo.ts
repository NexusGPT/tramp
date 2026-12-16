import { dbOf, notFound, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";

/** DELETE /v1/memo-rules/{memoRuleId} (EXP-16 "Forget memo"): the next payment is no longer filled by it. */
export async function forgetMemo(ctx: UseCaseContext, memoRuleId: string): Promise<{ id: string; forgotten: true }> {
  const session = sessionOf(ctx);
  const r = await dbOf(ctx).pool.query(`DELETE FROM memo_rule WHERE id = $1 AND organisation_id = $2 AND person_id = $3`, [memoRuleId, session.organisationId, session.personId]);
  if ((r.rowCount ?? 0) === 0) throw notFound();
  return { id: memoRuleId, forgotten: true };
}
