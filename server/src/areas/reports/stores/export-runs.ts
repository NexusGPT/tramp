import type pg from "pg";
import { brusselsDateTime } from "../../../ports/clock.js";
import { asStore, newV2Id, requireStore, sqlOf } from "../db.js";

/**
 * The `export_run` store (section 5, prefix xrn_; no table in 0003 yet). Its key rule: UNIQUE (scheduled_export_id,
 * due_at), so a schedule job run twice at one due time writes ONE run (section 7 "Exports"; REP-21). The table that
 * contract-fix-v2 creates must carry that unique key (handoff).
 */
export interface ExportRun {
  id: string;
  organisationId: string;
  scheduledExportId: string | null;
  trigger: "schedule" | "run_now" | "download" | "send_now";
  dueAt: string | null;
  state: "processing" | "delivered" | "failed" | "outcome_unavailable";
  startedAt: string;
  completedAt: string | null;
  rowCount: number | null;
  fileName: string | null;
  fileKey: string | null;
  failureReason: string | null;
}

const COLS = "id, organisation_id, scheduled_export_id, trigger, due_at, state, started_at, completed_at, row_count, file_name, file_key, failure_reason";

function runOf(r: Record<string, unknown>): ExportRun {
  const t = (v: unknown) => (v instanceof Date ? brusselsDateTime(v) : null);
  return {
    id: String(r.id),
    organisationId: String(r.organisation_id),
    scheduledExportId: (r.scheduled_export_id as string | null) ?? null,
    trigger: r.trigger as ExportRun["trigger"],
    dueAt: t(r.due_at),
    state: r.state as ExportRun["state"],
    startedAt: t(r.started_at) ?? "",
    completedAt: t(r.completed_at),
    rowCount: r.row_count === null || r.row_count === undefined ? null : Number(r.row_count),
    fileName: (r.file_name as string | null) ?? null,
    fileKey: (r.file_key as string | null) ?? null,
    failureReason: (r.failure_reason as string | null) ?? null,
  };
}

/**
 * Writes the `processing` run of one due time; null when that (export, due time) already has its run. The insert IS
 * the claim: only the worker whose row went in delivers.
 */
export async function claimRun(pool: pg.Pool, input: { organisationId: string; scheduledExportId: string; trigger: ExportRun["trigger"]; dueAt: string; at: string }): Promise<ExportRun | null> {
  await requireStore(pool, "export_run");
  const rows = await asStore("export_run", () => sqlOf(pool)<Record<string, unknown>>(
    `INSERT INTO export_run (${COLS}) VALUES ($1, $2, $3, $4, $5::timestamptz, 'processing', $6::timestamptz, NULL, NULL, NULL, NULL, NULL)
     ON CONFLICT (scheduled_export_id, due_at) DO NOTHING RETURNING ${COLS}`,
    [newV2Id("xrn"), input.organisationId, input.scheduledExportId, input.trigger, input.dueAt, input.at],
  ));
  return rows[0] === undefined ? null : runOf(rows[0]);
}

export async function finishRun(pool: pg.Pool, id: string, end: { state: "delivered" | "failed"; at: string; rowCount: number | null; fileName: string | null; fileKey: string | null; failureReason: string | null }): Promise<ExportRun> {
  const rows = await sqlOf(pool)<Record<string, unknown>>(
    `UPDATE export_run SET state = $2, completed_at = $3::timestamptz, row_count = $4, file_name = $5, file_key = $6, failure_reason = $7 WHERE id = $1 RETURNING ${COLS}`,
    [id, end.state, end.at, end.rowCount, end.fileName, end.fileKey, end.failureReason],
  );
  if (rows[0] === undefined) throw new Error(`finishRun: run ${id} vanished`);
  return runOf(rows[0]);
}

export async function runsOf(pool: pg.Pool, organisationId: string, scheduledExportId: string, page: { limit: number; offset: number }): Promise<ExportRun[]> {
  await requireStore(pool, "export_run");
  const rows = await sqlOf(pool)<Record<string, unknown>>(
    `SELECT ${COLS} FROM export_run WHERE organisation_id = $1 AND scheduled_export_id = $2 ORDER BY started_at DESC, id LIMIT $3 OFFSET $4`,
    [organisationId, scheduledExportId, page.limit, page.offset],
  );
  return rows.map(runOf);
}

/** A run of this export still processing (runExportNow answers conflict while one is). */
export async function processingRun(pool: pg.Pool, scheduledExportId: string): Promise<boolean> {
  await requireStore(pool, "export_run");
  const rows = await sqlOf(pool)<{ one: number }>(`SELECT 1 AS one FROM export_run WHERE scheduled_export_id = $1 AND state = 'processing' LIMIT 1`, [scheduledExportId]);
  return rows.length > 0;
}
