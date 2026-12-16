import type { AreaJob } from "../../ports/v2/index.js";
import type { JobContext } from "../../jobs/context.js";
import { activeConnectionOf, connectionById, liveConnections } from "./adapters/connection-store.js";
import { startRunOnce, unfinishedRuns } from "./adapters/run-store.js";
import { nightlyEntities } from "./adapters/setting-store.js";
import { hasAccountingPort, accountingPortOf } from "./port-of.js";
import { DIRECT_PROVIDERS } from "./domain/providers.js";
import { readBack } from "./run/read-back.js";
import { executeRun } from "./run/execute-run.js";
import { refreshConnection } from "./usecases/refresh-connection.js";

/** docs/spec/accounting-sync.md section 7: FIELDS_REFRESH_MINUTES. */
export const FIELDS_REFRESH_MINUTES = 60;
/** A Sync all waits for the next tick of this job (the answer is the queued run; the screen follows its progress). */
export const SYNC_RUN_EVERY_MINUTES = 1;

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A copy without the accounting seams has nothing to do: logged once per run, never thrown. */
async function ready(ctx: JobContext, job: string): Promise<boolean> {
  if (!hasAccountingPort(ctx.ports)) {
    ctx.log("warn", `job.${job}`, { skipped: "this copy has no accounting port (ports.accounting)" });
    return false;
  }
  return true;
}

/** Runs every queued sync run (Sync all, Sync selected): each to its end, one connection at a time. */
const syncRuns: AreaJob<JobContext> = {
  name: "sync-runs",
  area: "sync",
  cadence: { kind: "every_minutes", minutes: SYNC_RUN_EVERY_MINUTES },
  async run(ctx, time) {
    if (!(await ready(ctx, "sync-runs"))) return;
    const port = accountingPortOf(ctx.ports);
    for (const run of await unfinishedRuns(ctx.db.pool)) {
      const conn = await connectionById(ctx.db.pool, run.connectionId);
      if (!conn) continue;
      const counts = await executeRun({ db: ctx.db, port, files: ctx.ports.files, now: time.now }, run, conn);
      ctx.log("info", "job.sync-runs", { runId: run.id, ...(counts ?? { held: "another worker holds this run" }) });
    }
  },
};

/** "Nightly sync starts at midnight", per entity whose setting turned it on; it never retries a failed item. */
const nightly: AreaJob<JobContext> = {
  name: "sync-nightly",
  area: "sync",
  cadence: { kind: "daily" },
  async run(ctx, time) {
    if (!(await ready(ctx, "sync-nightly"))) return;
    const port = accountingPortOf(ctx.ports);
    for (const entityId of await nightlyEntities(ctx.db.pool)) {
      const conn = await activeConnectionOf(ctx.db.pool, entityId);
      if (!conn || !DIRECT_PROVIDERS.has(conn.provider)) continue;
      const { run, started } = await startRunOnce(ctx.db, { organisationId: conn.organisationId, connectionId: conn.id, entityIds: [entityId], trigger: "nightly", startedBy: null, startedAt: time.now });
      if (!started) continue;
      const counts = await executeRun({ db: ctx.db, port, files: ctx.ports.files, now: time.now }, run, conn);
      ctx.log("info", "job.sync-nightly", { runId: run.id, entityId, ...(counts ?? {}) });
    }
  },
};

/** "Fields refresh from the software every hour": chart and supplier edits of every linked company. */
const refresh: AreaJob<JobContext> = {
  name: "sync-fields-refresh",
  area: "sync",
  cadence: { kind: "every_minutes", minutes: FIELDS_REFRESH_MINUTES },
  async run(ctx, time) {
    if (!(await ready(ctx, "sync-fields-refresh"))) return;
    const port = accountingPortOf(ctx.ports);
    for (const conn of await liveConnections(ctx.db.pool)) {
      if (!DIRECT_PROVIDERS.has(conn.provider) || conn.remoteCompanyId === null || conn.entityId === null) continue;
      try {
        const read = await refreshConnection(ctx.db, port, conn, time.now, conn.organisationId);
        ctx.log("info", "job.sync-fields-refresh", { connectionId: conn.id, ...read });
      } catch (error) {
        ctx.log("error", "job.sync-fields-refresh", { connectionId: conn.id, error: messageOf(error) });
      }
    }
  },
};

/** "Synced entries are checked in the software every day": an entry gone from the software is marked so (SYNC-09). */
const readBackJob: AreaJob<JobContext> = {
  name: "sync-read-back",
  area: "sync",
  cadence: { kind: "daily" },
  async run(ctx, time) {
    if (!(await ready(ctx, "sync-read-back"))) return;
    const marked = await readBack(ctx.db, accountingPortOf(ctx.ports), time.now);
    ctx.log("info", "job.sync-read-back", { deletedInSoftware: marked });
  },
};

export const jobs: AreaJob<JobContext>[] = [syncRuns, nightly, refresh, readBackJob];
