import type { JobContext } from "../../jobs/context.js";
import type { AreaJob, AreaRunTime } from "../../ports/v2/index.js";
import { UPLOAD_LINK_MINUTES } from "./constants.js";
import { registerBillsIntakeArea } from "./register.js";
import { billsSql } from "./store.js";

registerBillsIntakeArea();

/**
 * UPLOAD_LINK_MINUTES (bill-pay.md section 7): "a link not used by then expires". An upload still `waiting` after
 * its end time is refused, so no request can take it later. Loading this file also registers the bills handler
 * with svc-intake's mailbox job (register.ts), which runs every INTAKE_READ_EVERY_MINUTES.
 */
async function expireUploads(ctx: JobContext, time: AreaRunTime): Promise<{ expired: number }> {
  const rows = await billsSql(ctx.db.pool)<{ id: string }>(`UPDATE upload SET state = 'refused' WHERE state = 'waiting' AND expires_at < $1::timestamptz RETURNING id`, [time.now]);
  return { expired: rows.length };
}

export const jobs: AreaJob<JobContext>[] = [{ name: "bills-intake.expireUploads", area: "bills-intake", cadence: { kind: "every_minutes", minutes: UPLOAD_LINK_MINUTES }, run: expireUploads }];
