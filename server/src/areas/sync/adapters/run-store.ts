import type { V2 } from "@tramp/contracts";
import { withTransaction } from "../../../core/index.js";
import type { CoreDatabase } from "../../../core/index.js";
import { int, newIdOf } from "./db.js";
import type { Db } from "./db.js";

export type SyncRunRow = V2.SyncRun;

const COLUMNS = `id, organisation_id, connection_id, entity_ids, trigger, started_by, started_at, finished_at, synced_count, failed_count, skipped_count`;
const iso = (v: unknown): string | null => (v === null || v === undefined ? null : v instanceof Date ? v.toISOString() : String(v));

function runOf(r: Record<string, unknown>): SyncRunRow {
  return {
    id: String(r.id),
    organisationId: String(r.organisation_id),
    connectionId: String(r.connection_id),
    entityIds: (r.entity_ids as string[]) ?? [],
    trigger: r.trigger as SyncRunRow["trigger"],
    startedBy: (r.started_by as string | null) ?? null,
    startedAt: iso(r.started_at),
    finishedAt: iso(r.finished_at),
    syncedCount: r.synced_count === null ? null : int(r.synced_count),
    failedCount: r.failed_count === null ? null : int(r.failed_count),
    skippedCount: r.skipped_count === null ? null : int(r.skipped_count),
  } as SyncRunRow;
}

export async function insertRun(db: Db, n: { organisationId: string; connectionId: string; entityIds: string[]; trigger: SyncRunRow["trigger"]; startedBy: string | null; startedAt: string }): Promise<SyncRunRow> {
  const id = newIdOf("syr");
  const r = await db.query(
    `INSERT INTO sync_run (id, organisation_id, connection_id, entity_ids, trigger, started_by, started_at, synced_count, failed_count, skipped_count)
     VALUES ($1, $2, $3, $4::text[], $5, $6, $7, 0, 0, 0) RETURNING ${COLUMNS}`,
    [id, n.organisationId, n.connectionId, n.entityIds, n.trigger, n.startedBy, n.startedAt],
  );
  return runOf(r.rows[0]!);
}

/**
 * Starts a run unless one of the connection is going: the check and the insert hold the connection's lock, so two taps
 * (or a tap and the nightly job) at the same moment start ONE run; the other gets the going run back.
 */
export async function startRunOnce(db: CoreDatabase, n: Parameters<typeof insertRun>[1]): Promise<{ run: SyncRunRow; started: boolean }> {
  return withTransaction(db, async (tx) => {
    await tx.query(`SELECT pg_advisory_xact_lock(hashtext('sync_run_of:' || $1))`, [n.connectionId]);
    const going = await goingRunOf(tx, n.connectionId);
    if (going) return { run: going, started: false };
    return { run: await insertRun(tx, n), started: true };
  });
}

/** A run of this connection that has not finished: "A sync is already running" (startSyncRun conflict). */
export async function goingRunOf(db: Db, connectionId: string): Promise<SyncRunRow | null> {
  const r = await db.query(`SELECT ${COLUMNS} FROM sync_run WHERE connection_id = $1 AND finished_at IS NULL ORDER BY started_at LIMIT 1`, [connectionId]);
  return r.rows[0] ? runOf(r.rows[0]) : null;
}

/** Every run not finished, oldest first (the run job's queue). */
export async function unfinishedRuns(db: Db): Promise<SyncRunRow[]> {
  const r = await db.query(`SELECT ${COLUMNS} FROM sync_run WHERE finished_at IS NULL ORDER BY started_at, id`);
  return r.rows.map(runOf);
}

/** One run whose entities are all inside the caller's scope, or null (an out-of-scope run answers not_found). */
export async function runIn(db: Db, organisationId: string, entityIds: readonly string[], id: string): Promise<SyncRunRow | null> {
  const r = await db.query(`SELECT ${COLUMNS} FROM sync_run WHERE id = $1 AND organisation_id = $2 AND entity_ids <@ $3::text[]`, [id, organisationId, entityIds]);
  return r.rows[0] ? runOf(r.rows[0]) : null;
}

export async function finishRun(db: Db, id: string, at: string, counts: { synced: number; failed: number; skipped: number }): Promise<void> {
  await db.query(`UPDATE sync_run SET finished_at = $2, synced_count = $3, failed_count = $4, skipped_count = $5 WHERE id = $1`, [id, at, counts.synced, counts.failed, counts.skipped]);
}

/** True while the run has not finished (read at the moment of asking). */
export async function runIsGoing(db: Db, id: string): Promise<boolean> {
  const r = await db.query(`SELECT finished_at IS NULL AS going FROM sync_run WHERE id = $1`, [id]);
  return r.rows[0]?.going === true;
}

/** Holds a run for one worker: a session-level advisory lock on the run id (two service copies never push one run twice). */
export async function tryHoldRun(db: Db, id: string): Promise<boolean> {
  const r = await db.query(`SELECT pg_try_advisory_lock(hashtext('sync_run:' || $1)) AS held`, [id]);
  return r.rows[0]?.held === true;
}

export async function releaseRun(db: Db, id: string): Promise<void> {
  await db.query(`SELECT pg_advisory_unlock(hashtext('sync_run:' || $1))`, [id]);
}
