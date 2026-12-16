import type { AreaJob } from "../../ports/index.js";
import type { JobContext } from "../../jobs/context.js";
import { hasStore } from "./db.js";
import { deliverRun } from "./deliver.js";
import { nextDue, Schedule } from "./schedule.js";
import { advanceExport, dueExports } from "./stores/scheduled-exports.js";
import { claimRun } from "./stores/export-runs.js";

/**
 * The scheduled export job (REP-21; section 8: every 1 minute). For each export due now: claim the run of its due time
 * (INSERT … ON CONFLICT DO NOTHING on (scheduled_export_id, due_at)), move its next run, deliver. Two workers at one
 * due time produce ONE run: the second claim inserts nothing and that worker moves on. With no table for the stores
 * yet, the job logs that once per run and does nothing (never an error loop).
 */
export async function runScheduledExports(job: JobContext, time: { now: string; today: string }): Promise<{ claimed: number; skipped: number }> {
  const pool = job.db.pool;
  if (!(await hasStore(pool, "scheduled_export")) || !(await hasStore(pool, "export_run"))) {
    job.log("info", "reports.scheduled-exports.off", { why: "the stores scheduled_export and export_run have no table yet (contract-fix-v2)" });
    return { claimed: 0, skipped: 0 };
  }
  let claimed = 0;
  let skipped = 0;
  for (const e of await dueExports(pool, time.now)) {
    const due = e.nextRunAt;
    if (due === null) continue;
    const run = await claimRun(pool, { organisationId: e.organisationId, scheduledExportId: e.id, trigger: "schedule", dueAt: due, at: time.now });
    if (run === null) {
      skipped += 1;
      continue;
    }
    claimed += 1;
    const schedule = Schedule.parse(e.schedule);
    await advanceExport(pool, e.id, due, schedule.kind === "cron" ? null : nextDue(schedule, due));
    const done = await deliverRun({ db: job.db, ports: job.ports }, e, run, time.now, time.today);
    job.log(done.state === "delivered" ? "info" : "warn", "reports.scheduled-export.run", { exportId: e.id, runId: run.id, state: done.state, reason: done.failureReason });
  }
  return { claimed, skipped };
}

export const jobs: AreaJob<JobContext>[] = [
  { name: "reports.scheduled-exports", area: "reports", cadence: { kind: "every_minutes", minutes: 1 }, run: runScheduledExports },
];
