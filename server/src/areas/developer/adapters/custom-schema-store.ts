import type pg from "pg";

/**
 * `custom_table` and `custom_column` (developer-platform.md 5.9), tables of 0003. A table is named by its api name,
 * unique per organisation; a column by its api name, unique per table. 0003 keeps neither unique (reported): the use
 * cases check it in the same transaction, with the table row locked.
 */
type Db = Pick<pg.Pool | pg.PoolClient, "query">;

export interface CustomTable { id: string; organisationId: string; kind: "native_extension" | "custom"; apiName: string; label: string; nativeTable: string | null }
export interface CustomColumn { id: string; tableId: string; apiName: string; label: string; type: "text" | "number" | "date" | "bool" | "pick" | "link"; linkTable: string | null; options: string[] | null }

type TableRaw = { id: string; organisation_id: string; kind: CustomTable["kind"]; api_name: string; label: string; native_table: string | null };
type ColumnRaw = { id: string; table_id: string; api_name: string; label: string; type: CustomColumn["type"]; link_table: string | null; options: string[] | null };
const tableOf = (r: TableRaw): CustomTable => ({ id: r.id, organisationId: r.organisation_id, kind: r.kind, apiName: r.api_name, label: r.label, nativeTable: r.native_table });
const columnOf = (r: ColumnRaw): CustomColumn => ({ id: r.id, tableId: r.table_id, apiName: r.api_name, label: r.label, type: r.type, linkTable: r.link_table, options: r.options });

export async function listTables(db: Db, organisationId: string, kind: string | null): Promise<CustomTable[]> {
  const res = await db.query<TableRaw>(
    `SELECT id, organisation_id, kind, api_name, label, native_table FROM custom_table WHERE organisation_id = $1 AND ($2::text IS NULL OR kind = $2) ORDER BY api_name`,
    [organisationId, kind],
  );
  return res.rows.map(tableOf);
}

export async function tableByName(db: Db, organisationId: string, apiName: string, lock = false): Promise<CustomTable | null> {
  const r = (await db.query<TableRaw>(`SELECT id, organisation_id, kind, api_name, label, native_table FROM custom_table WHERE organisation_id = $1 AND api_name = $2${lock ? " FOR UPDATE" : ""}`, [organisationId, apiName])).rows[0];
  return r ? tableOf(r) : null;
}

export async function insertTable(db: Db, t: CustomTable): Promise<CustomTable> {
  const res = await db.query<TableRaw>(
    `INSERT INTO custom_table (id, organisation_id, kind, api_name, label, native_table) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, organisation_id, kind, api_name, label, native_table`,
    [t.id, t.organisationId, t.kind, t.apiName, t.label, t.nativeTable],
  );
  return tableOf(res.rows[0] as TableRaw);
}

export async function renameTable(db: Db, organisationId: string, id: string, apiName: string): Promise<CustomTable> {
  const res = await db.query<TableRaw>(`UPDATE custom_table SET api_name = $3 WHERE organisation_id = $1 AND id = $2 RETURNING id, organisation_id, kind, api_name, label, native_table`, [organisationId, id, apiName]);
  return tableOf(res.rows[0] as TableRaw);
}

export async function columnsOf(db: Db, organisationId: string, tableId: string): Promise<CustomColumn[]> {
  const res = await db.query<ColumnRaw>(`SELECT id, table_id, api_name, label, type, link_table, options FROM custom_column WHERE organisation_id = $1 AND table_id = $2 ORDER BY api_name`, [organisationId, tableId]);
  return res.rows.map(columnOf);
}

export async function insertColumn(db: Db, organisationId: string, c: CustomColumn): Promise<CustomColumn> {
  const res = await db.query<ColumnRaw>(
    `INSERT INTO custom_column (id, organisation_id, table_id, api_name, label, type, link_table, options) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     RETURNING id, table_id, api_name, label, type, link_table, options`,
    [c.id, organisationId, c.tableId, c.apiName, c.label, c.type, c.linkTable, c.options],
  );
  return columnOf(res.rows[0] as ColumnRaw);
}

export async function renameColumn(db: Db, organisationId: string, id: string, apiName: string): Promise<CustomColumn> {
  const res = await db.query<ColumnRaw>(`UPDATE custom_column SET api_name = $3 WHERE organisation_id = $1 AND id = $2 RETURNING id, table_id, api_name, label, type, link_table, options`, [organisationId, id, apiName]);
  return columnOf(res.rows[0] as ColumnRaw);
}
