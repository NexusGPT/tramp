import type pg from "pg";
import { brusselsDateTime } from "../../../ports/clock.js";
import { asStore, requireStore, sqlOf } from "../db.js";
import type { Schedule } from "../schedule.js";

/**
 * The `scheduled_export` store (docs/spec/dashboards.md section 5, prefix sxp_; no table in 0003 yet, so every
 * call asks requireStore first). Columns follow the generator convention; jsonb for columns, steps and schedule,
 * text[] for the recipients.
 */
export interface ScheduledExport {
  id: string;
  organisationId: string;
  entityId: string | null;
  name: string;
  sourceKind: "report" | "dataset";
  reportId: string | null;
  dataset: string | null;
  content: "aggregated" | "raw";
  format: "csv";
  columns: string[] | null;
  steps: unknown[];
  destinationKind: "people" | "sftp" | "bucket";
  recipientPersonIds: string[];
  exportTargetId: string | null;
  folder: string | null;
  message: string | null;
  schedule: Schedule;
  notifyOn: "none" | "failed" | "successful" | "all";
  runAsPersonId: string;
  state: "on" | "off";
  nextRunAt: string | null;
  lastRunAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

const FIELDS: ReadonlyArray<[keyof ScheduledExport, string, string]> = [
  ["id", "id", ""], ["organisationId", "organisation_id", ""], ["entityId", "entity_id", ""], ["name", "name", ""],
  ["sourceKind", "source_kind", ""], ["reportId", "report_id", ""], ["dataset", "dataset", ""], ["content", "content", ""],
  ["format", "format", ""], ["columns", "columns", "::jsonb"], ["steps", "steps", "::jsonb"], ["destinationKind", "destination_kind", ""],
  ["recipientPersonIds", "recipient_person_ids", "::text[]"], ["exportTargetId", "export_target_id", ""], ["folder", "folder", ""],
  ["message", "message", ""], ["schedule", "schedule", "::jsonb"], ["notifyOn", "notify_on", ""], ["runAsPersonId", "run_as_person_id", ""],
  ["state", "state", ""], ["nextRunAt", "next_run_at", "::timestamptz"], ["lastRunAt", "last_run_at", "::timestamptz"],
  ["createdBy", "created_by", ""], ["createdAt", "created_at", "::timestamptz"], ["updatedAt", "updated_at", "::timestamptz"],
];
const JSON_FIELDS = new Set(["columns", "steps", "schedule"]);
const INSTANTS = new Set(["nextRunAt", "lastRunAt", "createdAt", "updatedAt"]);
const COLS = FIELDS.map(([, col]) => col).join(", ");

function exportOf(row: Record<string, unknown>): ScheduledExport {
  const out: Record<string, unknown> = {};
  for (const [field, col] of FIELDS) {
    const v = row[col];
    out[field] = INSTANTS.has(field) && v instanceof Date ? brusselsDateTime(v) : v;
  }
  return out as unknown as ScheduledExport;
}

function valuesOf(e: ScheduledExport): unknown[] {
  return FIELDS.map(([field]) => (JSON_FIELDS.has(field) ? JSON.stringify(e[field]) : e[field]));
}

export async function insertExport(pool: pg.Pool | pg.PoolClient, owner: pg.Pool, e: ScheduledExport): Promise<void> {
  await requireStore(owner, "scheduled_export");
  const params = FIELDS.map(([, , cast], i) => `$${i + 1}${cast}`).join(", ");
  await asStore("scheduled_export", () => sqlOf(pool)(`INSERT INTO scheduled_export (${COLS}) VALUES (${params})`, valuesOf(e)));
}

export async function saveExport(pool: pg.Pool, e: ScheduledExport): Promise<void> {
  await requireStore(pool, "scheduled_export");
  const sets = FIELDS.slice(1).map(([, col, cast], i) => `${col} = $${i + 2}${cast}`).join(", ");
  await asStore("scheduled_export", () => sqlOf(pool)(`UPDATE scheduled_export SET ${sets} WHERE id = $1`, valuesOf(e)));
}

export async function findExport(pool: pg.Pool, organisationId: string, id: string): Promise<ScheduledExport | null> {
  await requireStore(pool, "scheduled_export");
  const rows = await sqlOf(pool)<Record<string, unknown>>(`SELECT ${COLS} FROM scheduled_export WHERE id = $1 AND organisation_id = $2`, [id, organisationId]);
  return rows[0] === undefined ? null : exportOf(rows[0]);
}

export async function listExports(pool: pg.Pool, organisationId: string): Promise<ScheduledExport[]> {
  await requireStore(pool, "scheduled_export");
  const rows = await sqlOf(pool)<Record<string, unknown>>(`SELECT ${COLS} FROM scheduled_export WHERE organisation_id = $1 ORDER BY created_at, id`, [organisationId]);
  return rows.map(exportOf);
}

export async function deleteExport(pool: pg.Pool, organisationId: string, id: string): Promise<void> {
  await requireStore(pool, "scheduled_export");
  await sqlOf(pool)(`DELETE FROM scheduled_export WHERE id = $1 AND organisation_id = $2`, [id, organisationId]);
}

/** Every export switched on whose next run is due at `now`, across organisations (the job reads them all). */
export async function dueExports(pool: pg.Pool, now: string): Promise<ScheduledExport[]> {
  await requireStore(pool, "scheduled_export");
  const rows = await sqlOf(pool)<Record<string, unknown>>(`SELECT ${COLS} FROM scheduled_export WHERE state = 'on' AND next_run_at <= $1::timestamptz ORDER BY next_run_at, id`, [now]);
  return rows.map(exportOf);
}

/** Moves the next run from `due` to `next` only when it still reads `due` (a second worker changes nothing). */
export async function advanceExport(pool: pg.Pool, id: string, due: string, next: string | null): Promise<void> {
  await sqlOf(pool)(`UPDATE scheduled_export SET next_run_at = $3::timestamptz, last_run_at = $2::timestamptz WHERE id = $1 AND next_run_at = $2::timestamptz`, [id, due, next]);
}
