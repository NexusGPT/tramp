import { ReasonRecord } from "@tramp/contracts";
import type { OpenItem } from "@tramp/contracts";
import type pg from "pg";
import { chaseView, decideChase } from "../../src/domain/chase/index.js";
import type { Check } from "./report.js";
import { expectEqual, expectNone } from "./report.js";

/**
 * The chase, with domain-chase's own rules: on 17 Nov a chase run (job.chase) has nothing to do on any open item
 * of the seed (each reminder already sent, no hand-over day reached), and the days left before hand-over are the
 * drawn ones (getTodo.camille: Garage Nordique 3, Cabinet Alpha 9, Studio Quartz 13).
 */
type Row = Pick<OpenItem, "state" | "openedOn" | "askedDate" | "remindersSent" | "lastRemindedOn" | "handedOverOn" | "closedBy"> & {
  movementId: string; paidOn: string; every: number; after: number; reasonJson: unknown;
};

export async function checkChase(client: pg.Client, today: string): Promise<Check[]> {
  const rows = (await client.query<Row>(`
    SELECT o.movement_id AS "movementId", o.state, to_char(o.opened_on, 'YYYY-MM-DD') AS "openedOn", to_char(o.asked_date, 'YYYY-MM-DD') AS "askedDate",
           o.reminders_sent AS "remindersSent", to_char(o.last_reminded_on, 'YYYY-MM-DD') AS "lastRemindedOn", to_char(o.handed_over_on, 'YYYY-MM-DD') AS "handedOverOn",
           o.closed_by AS "closedBy", to_char(m.date, 'YYYY-MM-DD') AS "paidOn",
           CASE WHEN o.reason_code IS NULL THEN NULL ELSE jsonb_build_object('code', o.reason_code, 'note', o.reason_note, 'setBy', o.reason_set_by,
             'setAt', o.reason_set_at, 'decision', o.reason_decision, 'decidedBy', o.reason_decided_by, 'decidedAt', o.reason_decided_at) END AS "reasonJson",
           e.chase_remind_every_days AS every, e.chase_hand_over_after_days AS after
    FROM open_item o JOIN movement m ON m.id = o.movement_id JOIN entity e ON e.id = o.entity_id`)).rows;
  const busy: string[] = [];
  const left: Record<string, number | null> = {};
  for (const r of rows) {
    const rhythm = { remindEveryDays: r.every, handOverAfterDays: r.after };
    const reason = ReasonRecord.nullable().parse(r.reasonJson);
    const d = decideChase({ ...r, reason }, rhythm, today);
    if (d.action !== "none") busy.push(`${r.movementId}: ${d.action} due ${d.dueOn}`);
    if (r.state === "waiting" || r.state === "late") {
      left[r.movementId] = chaseView({ item: r, rhythm, paidOn: r.paidOn, today, handOverTo: null }).daysLeftBeforeHandOver;
    }
  }
  return [
    expectNone(`open items a chase run on ${today} would change, of ${rows.length}`, busy),
    expectEqual("days left before hand-over: Garage Nordique, Cabinet Alpha, Studio Quartz",
      [left["mv_gn20261017"], left["mv_ca20261029"], left["mv_sq20261116"]], [3, 9, 13]),
  ];
}
