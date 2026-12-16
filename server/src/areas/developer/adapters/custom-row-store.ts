import type pg from "pg";

/**
 * `custom_row` (developer-platform.md 5.9), table of 0003: values keyed by column api name. A row of a custom table has
 * an external key, unique per table (checked by the use cases; 0003 keeps no unique key, reported). A row of a native
 * extension names the native record it extends (`native_record_id`), and is visible only when that record is in the
 * reader's scope (section 9, "A custom column leaks across scope").
 */
type Db = Pick<pg.Pool | pg.PoolClient, "query">;

export interface CustomRow { id: string; tableId: string; externalKey: string | null; nativeRecordId: string | null; values: Record<string, unknown> }
type RowRaw = { id: string; table_id: string; external_key: string | null; native_record_id: string | null; values: Record<string, unknown> | null };
const rowOf = (r: RowRaw): CustomRow => ({ id: r.id, tableId: r.table_id, externalKey: r.external_key, nativeRecordId: r.native_record_id, values: r.values ?? {} });
const COLUMNS = "id, table_id, external_key, native_record_id, \"values\"";

/**
 * The SQL test that a native record id lies in scope, per native table of section 7.4 (null: an organisation-level
 * record, visible across the organisation). $3 is the session's entity ids.
 */
const SCOPE_TEST: Record<string, string> = {
  entity: `native_record_id = ANY($3::text[])`,
  person: `EXISTS (SELECT 1 FROM person p WHERE p.id = native_record_id AND (p.whole_organisation OR p.role <> 'member'
            OR EXISTS (SELECT 1 FROM person_entity pe WHERE pe.person_id = p.id AND pe.entity_id = ANY($3::text[]))))`,
  bill: `EXISTS (SELECT 1 FROM bill b WHERE b.id = native_record_id AND b.entity_id = ANY($3::text[]))`,
  movement: `EXISTS (SELECT 1 FROM movement m WHERE m.id = native_record_id AND m.entity_id = ANY($3::text[]))`,
};

export function scopeTestOf(nativeTable: string | null): string | null {
  return nativeTable === null ? null : (SCOPE_TEST[nativeTable] ?? null);
}

/** One page of a table's rows by id; a native extension's rows only for records in scope. */
export async function listRows(db: Db, organisationId: string, table: { id: string; nativeTable: string | null }, q: { entityIds: string[]; after: string | null; pageSize: number }): Promise<CustomRow[]> {
  const test = scopeTestOf(table.nativeTable);
  const res = await db.query<RowRaw>(
    `SELECT ${COLUMNS} FROM custom_row WHERE organisation_id = $1 AND table_id = $2 ${test ? `AND (${test})` : "AND $3::text[] IS NOT NULL"}
     AND ($4::text IS NULL OR id > $4) ORDER BY id LIMIT $5`,
    [organisationId, table.id, q.entityIds, q.after, q.pageSize],
  );
  return res.rows.map(rowOf);
}

export async function rowByKey(db: Db, organisationId: string, tableId: string, key: { externalKey?: string; nativeRecordId?: string; id?: string }): Promise<CustomRow | null> {
  const [col, val] = key.id ? ["id", key.id] : key.externalKey ? ["external_key", key.externalKey] : ["native_record_id", key.nativeRecordId ?? ""];
  const r = (await db.query<RowRaw>(`SELECT ${COLUMNS} FROM custom_row WHERE organisation_id = $1 AND table_id = $2 AND ${col} = $3 FOR UPDATE`, [organisationId, tableId, val])).rows[0];
  return r ? rowOf(r) : null;
}

export async function insertRow(db: Db, organisationId: string, r: CustomRow): Promise<CustomRow> {
  const res = await db.query<RowRaw>(`INSERT INTO custom_row (id, organisation_id, table_id, external_key, native_record_id, "values") VALUES ($1,$2,$3,$4,$5,$6) RETURNING ${COLUMNS}`, [
    r.id, organisationId, r.tableId, r.externalKey, r.nativeRecordId, JSON.stringify(r.values),
  ]);
  return rowOf(res.rows[0] as RowRaw);
}

export async function saveRow(db: Db, organisationId: string, r: CustomRow): Promise<CustomRow> {
  const res = await db.query<RowRaw>(`UPDATE custom_row SET external_key = $3, "values" = $4 WHERE organisation_id = $1 AND id = $2 RETURNING ${COLUMNS}`, [
    organisationId, r.id, r.externalKey, JSON.stringify(r.values),
  ]);
  return rowOf(res.rows[0] as RowRaw);
}

export async function deleteRows(db: Db, organisationId: string, tableId: string, ids: string[]): Promise<number> {
  return (await db.query(`DELETE FROM custom_row WHERE organisation_id = $1 AND table_id = $2 AND id = ANY($3::text[])`, [organisationId, tableId, ids])).rowCount ?? 0;
}

export async function rowInOrganisation(db: Db, organisationId: string, id: string): Promise<boolean> {
  return (await db.query(`SELECT 1 FROM custom_row WHERE organisation_id = $1 AND id = $2`, [organisationId, id])).rowCount === 1;
}

/** Moves one column's values to its new api name, on every row of the table (renameCustomColumn's same transaction). */
export async function renameValueKey(db: Db, organisationId: string, tableId: string, from: string, to: string): Promise<void> {
  await db.query(
    `UPDATE custom_row SET "values" = ("values" - $3::text) || jsonb_build_object($4::text, "values" -> $3::text)
     WHERE organisation_id = $1 AND table_id = $2 AND "values" ? $3::text`,
    [organisationId, tableId, from, to],
  );
}
