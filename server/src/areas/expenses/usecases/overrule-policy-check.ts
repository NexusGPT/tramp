import { z } from "zod";
import { dbOf, notFound, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { refusalOf } from "../approval.js";
import { storeVerdict } from "../checks.js";
import { findExpense } from "../load.js";

export const OverruleBody = z.object({ verdict: z.enum(["ok", "needs_review", "out_of_policy"]), reason: z.string().min(1).max(500) }).strict();

/** POST /v1/policy-checks/{policyCheckId}/overrule: a reviewer's verdict replaces the check's; never on one's own item. */
export async function overrulePolicyCheck(ctx: UseCaseContext, policyCheckId: string, body: z.infer<typeof OverruleBody>): Promise<unknown> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  return withTransaction(db, async (c) => {
    const r = await c.query<{ subjectType: string | null; subjectId: string }>(
      `SELECT subject_type AS "subjectType", subject_id AS "subjectId" FROM policy_check WHERE id = $1 AND organisation_id = $2 FOR UPDATE`,
      [policyCheckId, session.organisationId],
    );
    const check = r.rows[0];
    if (check === undefined || check.subjectType !== "expense") throw notFound();
    const x = await findExpense(c, session, check.subjectId);
    if (x === null) throw notFound();
    const refusal = refusalOf(session, x);
    if (refusal !== null) throw new ApiFailure("not_allowed", refusal);
    await c.query(`UPDATE policy_check SET verdict = $2, overruled_by = $3, overrule_reason = $4 WHERE id = $1`, [policyCheckId, body.verdict, session.personId, body.reason]);
    const verdict = await storeVerdict(c, x);
    return { id: policyCheckId, verdict: body.verdict, overruledBy: session.personId, overruleReason: body.reason, expense: { id: x.id, verdict } };
  });
}
