import { markBillPaid } from "../usecases/mark-bill-paid.js";
import { runMatching } from "../usecases/run-matching.js";
import { bankRead } from "./bank-read.js";
import { chaseRun } from "./chase.js";
import type { JobContext, RunTime } from "./context.js";
import { jobEvent, messageOf } from "./context.js";
import { notifyOpened } from "./opened.js";

export interface DailyOutcome {
  movementsAdded: number;
  billsPaid: string[];
  itemsOpened: number;
  noticesSent: number;
  reminded: number;
  handedOver: number;
}

/**
 * The daily run, in this order: bank read → each new movement marks its bill paid → one matching run per entity
 * (every entity: documents people added since yesterday are paired too) → one notice per new item with no
 * document → the chase. One entity or one movement that fails is logged with its real error and an event row, and
 * the run goes on with the next.
 */
export async function dailyRun(job: JobContext, time: RunTime): Promise<DailyOutcome> {
  const out: DailyOutcome = { movementsAdded: 0, billsPaid: [], itemsOpened: 0, noticesSent: 0, reminded: 0, handedOver: 0 };
  const added = await bankRead(job, time);
  out.movementsAdded = added.length;
  for (const m of added) {
    try {
      const paid = await markBillPaid(job, { entityId: m.entityId, movementId: m.id, time });
      if (paid !== null) out.billsPaid.push(paid.billId);
    } catch (error) {
      job.log("error", "job.markBillPaid.failed", { movementId: m.id, error: messageOf(error) });
    }
  }
  const entities = await job.db.pool.query<{ id: string; organisation_id: string }>(`SELECT id, organisation_id FROM entity ORDER BY id`);
  for (const e of entities.rows) {
    try {
      const outcome = await runMatching(job, { entityId: e.id, time });
      out.itemsOpened += outcome.opened.length;
      out.noticesSent += await notifyOpened(job, outcome);
    } catch (error) {
      job.log("error", "job.matching.failed", { entityId: e.id, error: messageOf(error) });
      await jobEvent(job, { organisationId: e.organisation_id, action: "job.matching", recordId: e.id, at: time.now, detail: { failed: messageOf(error) } });
    }
  }
  const chased = await chaseRun(job, time);
  out.reminded = chased.reminded;
  out.handedOver = chased.handedOver;
  return out;
}
