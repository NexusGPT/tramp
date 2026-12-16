import type { JobContext, RunTime } from "../../../jobs/context.js";
import { messageOf } from "../../../jobs/context.js";
import { reminderDue } from "../domain/contract-view.js";
import { portOrNull } from "../usecases/ports.js";

interface Row {
  id: string;
  organisation_id: string;
  entity_id: string;
  name: string;
  status: string;
  end_on: string | null;
  last_date_to_act: string | null;
}

/**
 * SUP-45: once a day, each contract whose last date to act (else its end) is SUP_REMINDER_DAYS days away sends ONE
 * notice to each finance lead of its organisation, through the notices port of notifications.md (svc-notices). The
 * dedupe key (contract, days) makes a second run of the same day send nothing new. Until that port is registered the
 * job logs that it cannot send and sends nothing. Answers how many notices it asked for.
 */
export async function contractReminders(job: JobContext, time: RunTime): Promise<number> {
  const notices = portOrNull("notices");
  const rows = (
    await job.db.pool.query<Row>(
      `SELECT id, organisation_id, entity_id, name, status, to_char(end_on, 'YYYY-MM-DD') AS end_on, to_char(last_date_to_act, 'YYYY-MM-DD') AS last_date_to_act
         FROM contract WHERE status IN ('active', 'ending_soon') AND COALESCE(last_date_to_act, end_on) >= $1::date ORDER BY id`,
      [time.today],
    )
  ).rows;
  let sent = 0;
  for (const c of rows) {
    const due = reminderDue({ status: c.status, endOn: c.end_on, lastDateToAct: c.last_date_to_act }, time.today);
    if (due === null) continue;
    if (notices === null) {
      job.log("warn", "suppliers.contract_reminder_unsent", { contractId: c.id, days: due.days, why: "the notices port of svc-notices is not registered" });
      continue;
    }
    const leads = await job.db.pool.query<{ id: string }>(`SELECT id FROM person WHERE organisation_id = $1 AND role = 'finance_lead' AND status = 'active' ORDER BY id`, [c.organisation_id]);
    for (const p of leads.rows) {
      try {
        await notices.send({
          organisationId: c.organisation_id, entityId: c.entity_id, recipientPersonId: p.id, kind: "contract_reminder", subjectType: "contract", subjectId: c.id,
          facts: { contractName: c.name, days: due.days, base: due.base, date: due.on }, dedupeKey: `contract_reminder:${c.id}:${due.days}:${p.id}`,
        });
        sent += 1;
      } catch (error) {
        job.log("error", "suppliers.contract_reminder_failed", { contractId: c.id, personId: p.id, error: messageOf(error) });
      }
    }
  }
  return sent;
}
