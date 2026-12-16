import type { AccountingPort } from "../../../adapters/accounting/port.js";
import type { CoreDatabase } from "../../../core/index.js";
import type { FilesPort } from "../../../ports/index.js";
import { linkOf } from "../adapters/connection-store.js";
import type { AccountingConnection } from "../adapters/connection-store.js";
import type { Db } from "../adapters/db.js";
import { finishRun, releaseRun, runIsGoing, tryHoldRun } from "../adapters/run-store.js";
import type { SyncRunRow } from "../adapters/run-store.js";
import { settingsOf } from "../adapters/setting-store.js";
import { readySubjects } from "../adapters/subject-store.js";
import { pushSubject } from "./push-subject.js";
import type { PushOutcome } from "./push-subject.js";

/** "What does not fit in one night waits for the next": at most this many subjects per run and connection (section 7). */
export const NIGHTLY_SYNC_MAX_ITEMS = 2000;

export interface RunDeps {
  db: CoreDatabase;
  port: AccountingPort;
  files: FilesPort;
  now: string;
}

export interface RunCounts {
  synced: number;
  failed: number;
  skipped: number;
}

/** The software's id of a chart option named by a setting (accounts.card, accounts.bank), or null. */
async function optionRef(db: Db, optionId: string | undefined): Promise<string | null> {
  if (optionId === undefined || optionId === null) return null;
  const r = await db.query(`SELECT external_ref FROM field_option WHERE id = $1`, [optionId]);
  return (r.rows[0]?.external_ref as string | null | undefined) ?? null;
}

/**
 * Runs one sync run to its end: every ready subject of each entity of the run goes to the run's connection, so an
 * entity's subjects only ever reach its own company (SYNC-13). One worker holds a run at a time (advisory lock); a
 * subject that fails is counted and the run goes on; the run always finishes with its counts.
 * `onlyMovementIds` narrows the run to the subjects a person picked (Sync selected, Retry).
 */
export async function executeRun(d: RunDeps, run: SyncRunRow, conn: AccountingConnection, onlyMovementIds: readonly string[] | null = null): Promise<RunCounts | null> {
  const holder = await d.db.pool.connect();
  try {
    if (!(await tryHoldRun(holder, run.id))) return null;
    // Read AFTER the hold: a job that listed this run before another worker finished it must not run it again.
    if (!(await runIsGoing(holder, run.id))) return null;
    const counts: RunCounts = { synced: 0, failed: 0, skipped: 0 };
    try {
      // A run only ever uses a connection of its own organisation, linked and active (never another's, never a stale one).
      if (conn.state === "linked" && conn.isActive && conn.organisationId === run.organisationId) await pushAll(d, run, conn, onlyMovementIds, counts);
    } finally {
      await finishRun(d.db.pool, run.id, d.now, counts);
    }
    return counts;
  } finally {
    await releaseRun(holder, run.id).catch(() => undefined);
    holder.release();
  }
}

async function pushAll(d: RunDeps, run: SyncRunRow, conn: AccountingConnection, onlyMovementIds: readonly string[] | null, counts: RunCounts): Promise<void> {
  const link = await linkOf(d.db.pool, conn);
  // No lock date (not supported, or the software did not answer): entries keep their date; a closed period is then
  // refused by the software itself and the item fails with its message.
  const lockDate = await d.port.readLockDate(link).catch(() => null);
  let budget = NIGHTLY_SYNC_MAX_ITEMS;
  for (const entityId of run.entityIds) {
    const settings = await settingsOf(d.db.pool, entityId);
    for (const subject of await readySubjects(d.db.pool, entityId, onlyMovementIds)) {
      if (budget <= 0) break;
      const setting = settings.find((s) => s.subjectKind === subject.kind)!;
      const counter = subject.kind === "card_movement" ? setting.accounts?.card : setting.accounts?.bank;
      const outcome: PushOutcome = await pushSubject(d, conn, link, subject, setting, {
        runId: run.id,
        by: run.startedBy,
        byPerson: run.trigger !== "nightly",
        lockDate,
        counterRef: await optionRef(d.db.pool, counter),
      });
      if (outcome === "synced") counts.synced += 1;
      if (outcome === "failed") counts.failed += 1;
      if (outcome === "skipped") counts.skipped += 1;
      if (outcome === "synced" || outcome === "failed") budget -= 1;
    }
  }
}
