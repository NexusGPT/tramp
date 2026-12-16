import type { JobContext, RunTime } from "../../../jobs/context.js";
import { jobEvent } from "../../../jobs/context.js";
import { aiFor, paymentPrompt } from "../ai.js";
import { AI_FILL_MIN_CONFIDENCE } from "../constants.js";
import { FACTS_SELECT } from "../load.js";
import type { ExpenseFacts } from "../load.js";

/**
 * EXP-03: for each new expense, the AI is asked ONCE for a memo (the ask is kept in the event log). Its memo fills
 * the field only when the field is still empty and the AI is at least EXP_AI_FILL_MIN_CONFIDENCE sure: a person's
 * memo and a rule's memo always win (section 7). No AI key: nothing is asked, nothing is sent (EXP-H4).
 */
export async function aiFillMemos(job: JobContext, time: RunTime): Promise<{ asked: number; filled: number }> {
  const r = await job.db.pool.query<ExpenseFacts>(
    `${FACTS_SELECT} WHERE e.state = 'to_complete'
       AND NOT EXISTS (SELECT 1 FROM event_log l WHERE l.organisation_id = e.organisation_id AND l.action = 'job.expenses.ai_fill' AND l.record_id = e.id)
     ORDER BY e.organisation_id, e.id LIMIT 500`,
  );
  let asked = 0;
  let filled = 0;
  const ports = new Map<string, Awaited<ReturnType<typeof aiFor>>>();
  for (const x of r.rows) {
    if (!ports.has(x.organisationId)) ports.set(x.organisationId, await aiFor(job.db.pool, x.organisationId));
    const ai = ports.get(x.organisationId) ?? null;
    if (ai === null) continue;
    await jobEvent(job, { organisationId: x.organisationId, action: "job.expenses.ai_fill", recordId: x.id, at: time.now, detail: {} });
    asked++;
    const p = await ai.propose({ session: null, organisationId: x.organisationId, subjectType: "expense", subjectId: x.id, kind: "expense_memo", prompt: { payment: paymentPrompt({ ...x, memo: null }) } });
    const memo = (p.value as { memo?: unknown } | null)?.memo;
    if (typeof memo !== "string" || memo.trim().length === 0 || p.confidence < AI_FILL_MIN_CONFIDENCE) continue;
    const u = await job.db.pool.query(`UPDATE expense SET memo = $2, memo_source = 'ai' WHERE id = $1 AND memo IS NULL`, [x.id, memo.trim().slice(0, 1000)]);
    filled += u.rowCount ?? 0;
  }
  return { asked, filled };
}
