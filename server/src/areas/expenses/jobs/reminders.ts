import type { JobContext, RunTime } from "../../../jobs/context.js";
import { REMIND_EVERY_DAYS } from "../constants.js";
import { addDays } from "../db.js";
import { FACTS_SELECT } from "../load.js";
import type { ExpenseFacts } from "../load.js";
import { missingWords, sendNotice } from "../notices.js";
import { missingOf, requirementsOf } from "../requirements.js";

/**
 * The reminders of open expenses (EXP-04, EXP-27, row 60): an expense that still misses something gets a notice
 * when none of its dated notices (key `expense:<id>:<day>`, the day of the run or of a reviewer's reminder that sent
 * it, never the moment the notice part wrote it) is younger than EXP_REMIND_EVERY_DAYS. What the person declared ("I have no receipt") or
 * a reviewer dismissed is no longer missing, so it is never asked again. A person's reminder pause is kept.
 */
export async function remindOpenExpenses(job: JobContext, time: RunTime): Promise<{ sent: number }> {
  const r = await job.db.pool.query<ExpenseFacts>(
    `${FACTS_SELECT} WHERE e.state IN ('to_complete', 'changes_requested')
       AND NOT EXISTS (SELECT 1 FROM notice n WHERE n.organisation_id = e.organisation_id
                       AND substring(n.dedupe_key FROM '^expense:' || e.id || ':(?:manual:)?([0-9]{4}-[0-9]{2}-[0-9]{2})$')::date > $1::date)
     ORDER BY e.organisation_id, e.id LIMIT 5000`,
    [addDays(time.today, -REMIND_EVERY_DAYS)],
  );
  let sent = 0;
  for (const x of r.rows) {
    const missing = missingOf(await requirementsOf(job.db.pool, x));
    if (missing.length === 0) continue;
    const paused = await job.db.pool.query(`SELECT 1 FROM reminder_pause WHERE organisation_id = $1 AND person_id = $2 AND "from" <= $3::date AND until >= $3::date LIMIT 1`, [x.organisationId, x.spenderPersonId, time.today]);
    if (paused.rows.length > 0) continue;
    const before = await job.db.pool.query(`SELECT 1 FROM notice WHERE organisation_id = $1 AND dedupe_key LIKE $2 LIMIT 1`, [x.organisationId, `expense:${x.id}:%`]);
    const created = await sendNotice(job.db.pool, time.now, {
      organisationId: x.organisationId, entityId: x.entityId, recipientPersonId: x.spenderPersonId, kind: before.rows.length > 0 ? "expense_reminder" : "expense_missing",
      expenseId: x.id, movementId: x.movementId, facts: { missing: missingWords(missing), missingKinds: missing }, dedupeKey: `expense:${x.id}:${time.today}`,
    });
    if (created) sent++;
  }
  return { sent };
}
