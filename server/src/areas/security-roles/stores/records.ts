import type pg from "pg";

/**
 * One adapter for the plain tables of this area in migration 0003 (department, location, people_group, person_field,
 * invite_link, organisation_closure, sync_issue). Every query is filtered on the caller's organisation; column names
 * come from the fixed lists below, never from input. Rows come back in the contract's camelCase record shape.
 */
export const TABLES = {
  department: ["name", "cost_centre_code", "archived_at", "source"],
  location: ["entity_id", "name", "archived_at", "source"],
  people_group: ["name"],
  person_field: ["name", "kind", "choices", "description", "scim_attribute"],
  invite_link: ["token_sha256", "role_id", "department_id", "location_id", "reports_to", "entity_ids", "state", "created_by"],
  organisation_closure: ["asked_by", "asked_at", "confirmed_by", "confirmed_at", "state"],
  sync_issue: ["connection_id", "person_id", "cause", "detail", "opened_at", "closed_at"],
} as const;
export type Table = keyof typeof TABLES;
export type Rec = Record<string, unknown> & { id: string; organisationId: string };
type Db = pg.Pool | pg.PoolClient;

const camel = (s: string): string => s.replace(/_([a-z0-9])/g, (_m, c: string) => c.toUpperCase());
const snake = (s: string): string => s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

function recOf(row: Record<string, unknown>): Rec {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[camel(k)] = v instanceof Date ? v.toISOString() : v;
  return out as Rec;
}

/** Keeps the keys of `values` that are columns of the table (camelCase in, snake_case out). */
function columnsOf(table: Table, values: Record<string, unknown>): Array<[string, unknown]> {
  const allowed: readonly string[] = TABLES[table];
  return Object.entries(values).map(([k, v]): [string, unknown] => [snake(k), v]).filter(([c]) => allowed.includes(c));
}

export async function listRecords(db: Db, table: Table, organisationId: string, where = "TRUE", values: unknown[] = []): Promise<Rec[]> {
  const q = `SELECT * FROM ${table} WHERE organisation_id = $1 AND (${where}) ORDER BY id`;
  return (await db.query<Record<string, unknown>>(q, [organisationId, ...values])).rows.map(recOf);
}

export async function getRecord(db: Db, table: Table, organisationId: string, id: string): Promise<Rec | null> {
  const row = (await db.query<Record<string, unknown>>(`SELECT * FROM ${table} WHERE organisation_id = $1 AND id = $2`, [organisationId, id])).rows[0];
  return row === undefined ? null : recOf(row);
}

export async function insertRecord(db: Db, table: Table, organisationId: string, id: string, values: Record<string, unknown>): Promise<Rec> {
  const cols = columnsOf(table, values);
  const names = ["id", "organisation_id", ...cols.map(([c]) => c)];
  const q = `INSERT INTO ${table} (${names.join(", ")}) VALUES (${names.map((_n, i) => `$${i + 1}`).join(", ")}) RETURNING *`;
  const row = (await db.query<Record<string, unknown>>(q, [id, organisationId, ...cols.map(([, v]) => v)])).rows[0];
  if (row === undefined) throw new Error(`insert into ${table} returned no row`);
  return recOf(row);
}

export async function updateRecord(db: Db, table: Table, organisationId: string, id: string, values: Record<string, unknown>): Promise<Rec | null> {
  const cols = columnsOf(table, values);
  if (cols.length === 0) return getRecord(db, table, organisationId, id);
  const set = cols.map(([c], i) => `${c} = $${i + 3}`).join(", ");
  const row = (await db.query<Record<string, unknown>>(`UPDATE ${table} SET ${set} WHERE organisation_id = $1 AND id = $2 RETURNING *`, [organisationId, id, ...cols.map(([, v]) => v)])).rows[0];
  return row === undefined ? null : recOf(row);
}

export async function deleteRecord(db: Db, table: Table, organisationId: string, id: string): Promise<boolean> {
  return ((await db.query(`DELETE FROM ${table} WHERE organisation_id = $1 AND id = $2`, [organisationId, id])).rowCount ?? 0) > 0;
}
