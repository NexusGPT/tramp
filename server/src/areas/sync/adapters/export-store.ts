import type { LayoutColumn } from "../domain/csv.js";
import type { Db } from "./db.js";

/** One row of Export history (4.7), store export_file. */
export interface ExportRow {
  id: string;
  entityId: string;
  connectionId: string;
  layoutId: string | null;
  subjectKind: string;
  itemIds: string[];
  fileKey: string;
  choice: "mark_as_synced" | "just_download" | "preview";
  state: "exported" | "reset";
  createdBy: string;
  createdAt: string | null;
}

const COLUMNS = `id, entity_id, connection_id, layout_id, subject_kind, item_ids, file_key, choice, state, created_by, created_at`;
const iso = (v: unknown): string | null => (v === null || v === undefined ? null : v instanceof Date ? v.toISOString() : String(v));

function exportOf(r: Record<string, unknown>): ExportRow {
  return {
    id: String(r.id),
    entityId: String(r.entity_id),
    connectionId: String(r.connection_id),
    layoutId: (r.layout_id as string | null) ?? null,
    subjectKind: String(r.subject_kind),
    itemIds: (r.item_ids as string[]) ?? [],
    fileKey: String(r.file_key),
    choice: r.choice as ExportRow["choice"],
    state: r.state as ExportRow["state"],
    createdBy: String(r.created_by),
    createdAt: iso(r.created_at),
  };
}

export async function insertExport(db: Db, organisationId: string, e: Omit<ExportRow, "state">): Promise<void> {
  await db.query(
    `INSERT INTO export_file (id, organisation_id, entity_id, connection_id, layout_id, subject_kind, item_ids, file_key, choice, state, created_by, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7::text[], $8, $9, 'exported', $10, $11)`,
    [e.id, organisationId, e.entityId, e.connectionId, e.layoutId, e.subjectKind, e.itemIds, e.fileKey, e.choice, e.createdBy, e.createdAt],
  );
}

export async function exportsOf(db: Db, entityIds: readonly string[]): Promise<ExportRow[]> {
  const r = await db.query(`SELECT ${COLUMNS} FROM export_file WHERE entity_id = ANY($1::text[]) ORDER BY created_at DESC, id`, [entityIds]);
  return r.rows.map(exportOf);
}

export async function exportIn(db: Db, entityIds: readonly string[], id: string, lock = false): Promise<ExportRow | null> {
  const r = await db.query(`SELECT ${COLUMNS} FROM export_file WHERE id = $1 AND entity_id = ANY($2::text[])${lock ? " FOR UPDATE" : ""}`, [id, entityIds]);
  return r.rows[0] ? exportOf(r.rows[0]) : null;
}

export async function setExportReset(db: Db, id: string): Promise<void> {
  await db.query(`UPDATE export_file SET state = 'reset' WHERE id = $1`, [id]);
}

/** One export layout (4.10). */
export interface LayoutRow {
  id: string;
  entityId: string;
  name: string;
  subjectKind: string;
  columns: LayoutColumn[];
  refundsNegative: boolean;
  preset: "standard" | "iif" | null;
}

function layoutOf(r: Record<string, unknown>): LayoutRow {
  return {
    id: String(r.id),
    entityId: String(r.entity_id),
    name: String(r.name),
    subjectKind: String(r.subject_kind),
    columns: (r.columns as LayoutColumn[]) ?? [],
    refundsNegative: r.refunds_negative === true,
    preset: (r.preset as LayoutRow["preset"]) ?? null,
  };
}

export async function layoutsOf(db: Db, entityIds: readonly string[]): Promise<LayoutRow[]> {
  const r = await db.query(`SELECT * FROM export_layout WHERE entity_id = ANY($1::text[]) ORDER BY entity_id, name, id`, [entityIds]);
  return r.rows.map(layoutOf);
}

export async function layoutIn(db: Db, entityIds: readonly string[], id: string): Promise<LayoutRow | null> {
  const r = await db.query(`SELECT * FROM export_layout WHERE id = $1 AND entity_id = ANY($2::text[])`, [id, entityIds]);
  return r.rows[0] ? layoutOf(r.rows[0]) : null;
}

export async function saveLayout(db: Db, organisationId: string, l: LayoutRow): Promise<void> {
  const values = [l.id, organisationId, l.entityId, l.name, l.subjectKind, JSON.stringify(l.columns), l.refundsNegative, l.preset];
  const updated = await db.query(
    `UPDATE export_layout SET entity_id = $3, name = $4, subject_kind = $5, columns = $6::jsonb, refunds_negative = $7, preset = $8 WHERE id = $1 AND organisation_id = $2`,
    values,
  );
  if ((updated.rowCount ?? 0) > 0) return;
  await db.query(`INSERT INTO export_layout (id, organisation_id, entity_id, name, subject_kind, columns, refunds_negative, preset) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)`, values);
}
