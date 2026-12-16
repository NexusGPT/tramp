import { z } from "zod";
import { SIGNED_LINK_SECONDS } from "../../../adapters/files/keys.js";
import { dbOf, requireEntityInScope, sessionOf } from "../../../core/index.js";
import type { SignedFileLink } from "@tramp/contracts";
import type { UseCaseContext } from "../../../ports/index.js";
import { csvField } from "../domain/csv.js";
import { zipOf } from "../domain/zip.js";
import { newIdOf } from "../adapters/db.js";
import { parse } from "./parse.js";

/** docs/spec/accounting-sync.md section 7 BACKUP_ROWS_MAX: "A backup keeps the latest 50,000 synced records per type." */
export const BACKUP_ROWS_MAX = 50_000;

/** Each record type of the backup: its file name and its query (no secret column is ever read). */
const TYPES: ReadonlyArray<{ file: string; sql: string }> = [
  { file: "sync_items.csv", sql: `SELECT id, subject_type, subject_id, connection_id, operation, state, remote_id, accounting_date, amount_cents, amount_currency, error_message, synced_at FROM sync_item WHERE entity_id = $1 ORDER BY accounting_date DESC, id LIMIT ${BACKUP_ROWS_MAX}` },
  { file: "sync_runs.csv", sql: `SELECT id, connection_id, trigger, started_by, started_at, finished_at, synced_count, failed_count, skipped_count FROM sync_run WHERE $1 = ANY(entity_ids) ORDER BY started_at DESC LIMIT ${BACKUP_ROWS_MAX}` },
  { file: "sync_settings.csv", sql: `SELECT subject_kind, enabled, entry_kind, accounts::text, journal_id, date_used, sync_currency, send_files, nightly FROM sync_setting WHERE entity_id = $1 ORDER BY subject_kind` },
  { file: "connections.csv", sql: `SELECT id, provider, state, label, remote_company_id, base_url, is_active, last_refreshed_at FROM connection WHERE kind = 'accounting' AND entity_id = $1 ORDER BY id` },
  { file: "exports.csv", sql: `SELECT id, subject_kind, choice, state, cardinality(item_ids) AS rows, created_by, created_at FROM export_file WHERE entity_id = $1 ORDER BY created_at DESC LIMIT ${BACKUP_ROWS_MAX}` },
  { file: "codings.csv", sql: `SELECT id, subject_type, subject_id, state, accounting_date, synced_how, sync_ref FROM coding WHERE entity_id = $1 AND state = 'synced' ORDER BY accounting_date DESC LIMIT ${BACKUP_ROWS_MAX}` },
];

const text = (v: unknown) => (v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v));

/** Download backup (4.8 step 1): a zip of one CSV per record type of the entity, behind a signed link. */
export async function downloadAccountingBackup(ctx: UseCaseContext, rawQuery: unknown): Promise<{ id: string; file: SignedFileLink }> {
  const session = sessionOf(ctx);
  const q = parse(z.object({ entityId: z.string() }).strict(), rawQuery ?? {});
  requireEntityInScope(session, q.entityId);
  const db = dbOf(ctx).pool;
  const files: Array<{ name: string; text: string }> = [];
  for (const t of TYPES) {
    const r = await db.query(t.sql, [q.entityId]);
    const head = r.fields.map((f) => csvField(f.name)).join(",");
    const rows = r.rows.map((row) => r.fields.map((f) => csvField(text((row as Record<string, unknown>)[f.name]))).join(","));
    files.push({ name: t.file, text: `${[head, ...rows].join("\r\n")}\r\n` });
  }
  const id = newIdOf("bkp");
  const key = `${q.entityId}/backups/${id}.zip`;
  await ctx.ports.files.put({ key, bytes: zipOf(files), contentType: "application/zip" });
  const file = await ctx.ports.files.signedRead({ key, fileName: `tramp-accounting-backup-${ctx.ports.clock.today()}.zip`, contentType: "application/zip", expiresInSeconds: SIGNED_LINK_SECONDS });
  return { id, file };
}
