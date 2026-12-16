import type { JobContext, RunTime } from "../../../jobs/context.js";
import { jobEvent } from "../../../jobs/context.js";
import { aiFor, paymentPrompt } from "../ai.js";
import { AI_FILL_MIN_CONFIDENCE } from "../constants.js";
import { FACTS_SELECT } from "../load.js";
import { euroOfPayment } from "../money.js";
import type { ExpenseFacts } from "../load.js";
import { publishedFor, requirementsOf, missingOf } from "../requirements.js";
import { matches } from "../rules.js";

/**
 * Spine 16, EXP-H4: "AI clears the review of a low-risk expense only when the customer switched it on and every
 * written rule passes". Switched on = an `ai_clear` rule of the published policy whose conditions the payment meets
 * (the €100 line). Every rule passes = verdict ok and nothing missing. Then the AI is asked once; only its sure
 * "approve" clears it, said on the expense (`cleared_by_ai`). No key, over the line, or a flag: nothing is sent.
 * Clearing approves the expense; it never creates a payment order (tramp moves no money).
 */
export async function aiClearLowRisk(job: JobContext, time: RunTime): Promise<{ asked: number; cleared: number }> {
  const r = await job.db.pool.query<ExpenseFacts>(
    `${FACTS_SELECT} WHERE e.state = 'submitted' AND e.cleared_by_ai = false AND coalesce(e.verdict, 'ok') = 'ok'
       AND NOT EXISTS (SELECT 1 FROM event_log l WHERE l.organisation_id = e.organisation_id AND l.action = 'job.expenses.ai_clear' AND l.record_id = e.id)
     ORDER BY e.organisation_id, e.id LIMIT 500`,
  );
  let asked = 0;
  let cleared = 0;
  for (const x of r.rows) {
    const policy = await publishedFor(job.db.pool, x);
    const facts = { amountCents: (await euroOfPayment(x))?.cents ?? null, counterparty: x.counterparty, last4: null };
    if (!policy?.rules.some((rule) => rule.kind === "ai_clear" && rule.appliesTo === "expense" && matches(rule.conditions, facts))) continue;
    if (missingOf(await requirementsOf(job.db.pool, x, policy)).length > 0) continue;
    const ai = await aiFor(job.db.pool, x.organisationId);
    if (ai === null) continue;
    await jobEvent(job, { organisationId: x.organisationId, action: "job.expenses.ai_clear", recordId: x.id, at: time.now, detail: {} });
    asked++;
    const p = await ai.propose({ session: null, organisationId: x.organisationId, subjectType: "expense", subjectId: x.id, kind: "expense_review", prompt: { payment: paymentPrompt(x), policyVersion: policy.number } });
    if ((p.value as { decision?: unknown } | null)?.decision !== "approve" || p.confidence < AI_FILL_MIN_CONFIDENCE) continue;
    const u = await job.db.pool.query(`UPDATE expense SET state = 'approved', cleared_by_ai = true WHERE id = $1 AND state = 'submitted' AND cleared_by_ai = false`, [x.id]);
    cleared += u.rowCount ?? 0;
  }
  return { asked, cleared };
}
