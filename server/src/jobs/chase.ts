import type { OpenItem } from "@tramp/contracts";
import { decideChase } from "../domain/chase/index.js";
import { brusselsDateTime } from "../ports/clock.js";
import type { JobContext, RunTime } from "./context.js";
import { jobEvent, messageOf } from "./context.js";
import { entityPeopleTokens, financeLeadTokens, handOverNotice, missingNotice, sendNotice } from "./notify.js";

interface ChaseRow {
  id: string;
  entity_id: string;
  organisation_id: string;
  movement_id: string;
  state: "waiting" | "late";
  opened_on: string;
  reminders_sent: number;
  last_reminded_on: string | null;
  handed_over_on: string | null;
  reason_code: "no_document_exists" | "lost" | "bank_fee" | "own_transfer" | "other" | null;
  reason_note: string | null;
  reason_set_by: string | null;
  reason_set_at: Date | null;
  reason_decision: "approved" | "rejected" | null;
  reason_decided_by: string | null;
  reason_decided_at: Date | null;
  remind_every: number;
  hand_over_after: number;
  counterparty: string;
  cents: string;
  paid_on: string;
}

function itemOf(r: ChaseRow): Pick<OpenItem, "state" | "openedOn" | "remindersSent" | "lastRemindedOn" | "handedOverOn" | "reason" | "closedBy"> {
  const reason =
    r.reason_code === null || r.reason_set_at === null
      ? null
      : {
          code: r.reason_code,
          note: r.reason_note,
          setBy: r.reason_set_by,
          setAt: brusselsDateTime(r.reason_set_at),
          decision: r.reason_decision,
          decidedBy: r.reason_decided_by,
          decidedAt: r.reason_decided_at === null ? null : brusselsDateTime(r.reason_decided_at),
        };
  return { state: r.state, openedOn: r.opened_on, remindersSent: r.reminders_sent, lastRemindedOn: r.last_reminded_on, handedOverOn: r.handed_over_on, reason, closedBy: null };
}

/**
 * job.chase (daily): domain-chase's decideChase once per waiting or late item, on the rhythm its entity holds
 * today. The patch is saved FIRST, guarded on the values it was decided from, so a second run (or a second copy of
 * the service) that day changes nothing and notifies nobody; then one event row, then the push: a reminder to the
 * entity's people, a hand-over to the finance leads. Nothing here sends an email.
 */
export async function chaseRun(job: JobContext, time: RunTime): Promise<{ reminded: number; handedOver: number }> {
  const rows = await job.db.pool.query<ChaseRow>(
    `SELECT o.id, o.entity_id, e.organisation_id, o.movement_id, o.state, to_char(o.opened_on, 'YYYY-MM-DD') AS opened_on, o.reminders_sent,
            to_char(o.last_reminded_on, 'YYYY-MM-DD') AS last_reminded_on, to_char(o.handed_over_on, 'YYYY-MM-DD') AS handed_over_on,
            o.reason_code, o.reason_note, o.reason_set_by, o.reason_set_at, o.reason_decision, o.reason_decided_by, o.reason_decided_at,
            e.chase_remind_every_days AS remind_every, e.chase_hand_over_after_days AS hand_over_after,
            m.counterparty, m.amount_cents::text AS cents, to_char(m.date, 'YYYY-MM-DD') AS paid_on
       FROM open_item o JOIN entity e ON e.id = o.entity_id JOIN movement m ON m.id = o.movement_id AND m.entity_id = o.entity_id
      WHERE o.state IN ('waiting', 'late') ORDER BY o.entity_id, o.opened_on, o.id`,
  );
  const done = { reminded: 0, handedOver: 0 };
  for (const r of rows.rows) {
    try {
      const rhythm = { remindEveryDays: r.remind_every, handOverAfterDays: r.hand_over_after };
      const decision = decideChase(itemOf(r), rhythm, time.today);
      if (decision.action === "none") continue;
      const p = decision.patch;
      const saved = await job.db.pool.query(
        `UPDATE open_item SET state = $3, reminders_sent = $4, last_reminded_on = $5, handed_over_on = $6
          WHERE id = $1 AND entity_id = $2 AND state = $7 AND last_reminded_on IS NOT DISTINCT FROM $8::date AND handed_over_on IS NULL`,
        [r.id, r.entity_id, p.state ?? r.state, p.remindersSent ?? r.reminders_sent, p.lastRemindedOn ?? r.last_reminded_on, p.handedOverOn ?? null, r.state, r.last_reminded_on],
      );
      if ((saved.rowCount ?? 0) === 0) continue; // another run saved this step first
      await jobEvent(job, {
        organisationId: r.organisation_id,
        action: "job.chase",
        recordId: r.id,
        at: time.now,
        detail: { step: decision.action, dueOn: decision.dueOn, movementId: r.movement_id },
      });
      const facts = { movementId: r.movement_id, counterparty: r.counterparty, amount: { cents: Number(r.cents), currency: "EUR" as const }, paidOn: r.paid_on };
      if (decision.action === "remind") {
        done.reminded += 1;
        await sendNotice(job, missingNotice(await entityPeopleTokens(job, r.organisation_id, r.entity_id), facts), { openItemId: r.id, why: "reminder" });
      } else {
        done.handedOver += 1;
        await sendNotice(job, handOverNotice(await financeLeadTokens(job, r.organisation_id), facts, r.hand_over_after), { openItemId: r.id, why: "hand-over" });
      }
    } catch (error) {
      job.log("error", "job.chase.failed", { openItemId: r.id, error: messageOf(error) });
      await jobEvent(job, { organisationId: r.organisation_id, action: "job.chase", recordId: r.id, at: time.now, detail: { failed: messageOf(error) } });
    }
  }
  return done;
}
