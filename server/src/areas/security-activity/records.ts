import { ID_PREFIX, V2 } from "@tramp/contracts";
import type pg from "pg";

/**
 * The record directory of the Activity log: from a record id (its prefix) to its table, the entity it belongs to and
 * the words that name it ("Delvaux Transport & Logistique BVBA" for a bill). Version 1's event_log stores only the
 * record id, so the entity and the label are read from the record's own table, every query inside one organisation.
 */
const TABLE_OF_PREFIX: ReadonlyMap<string, string> = new Map([
  ...Object.entries(ID_PREFIX).map(([table, prefix]): [string, string] => [prefix, table]),
  ...Object.entries(V2.V2_ID_PREFIX).flatMap(([table, prefix]): Array<[string, string]> => (prefix === null ? [] : [[prefix, table]])),
]);

export function tableOf(recordId: string): string | null {
  const prefix = recordId.slice(0, recordId.indexOf("_"));
  return TABLE_OF_PREFIX.get(prefix) ?? null;
}

/** The columns of every table of the public schema, read once per pool (table names are never taken from a request). */
const columnCache = new WeakMap<pg.Pool, Promise<Map<string, Set<string>>>>();
async function columnsOf(pool: pg.Pool): Promise<Map<string, Set<string>>> {
  let cached = columnCache.get(pool);
  if (cached === undefined) {
    cached = pool
      .query<{ table_name: string; column_name: string }>(`SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public'`)
      .then((r) => {
        const m = new Map<string, Set<string>>();
        for (const row of r.rows) m.set(row.table_name, (m.get(row.table_name) ?? new Set()).add(row.column_name));
        return m;
      });
    columnCache.set(pool, cached);
  }
  return cached;
}

/** The first column a table names a row with, in this order. */
const LABEL_COLUMNS = ["name", "label", "title", "number", "file_name", "subject"] as const;

/** The column that names who created a row, when the table has one. */
const CREATOR_COLUMNS = ["created_by", "added_by", "created_by_person_id", "requested_by", "submitted_by"] as const;

export interface RecordFacts {
  type: string | null;
  entityId: string | null;
  label: string | null;
  /** The person who created the record (its table's creator column), or null when the table keeps none. */
  creatorId: string | null;
}

/**
 * The facts of each record id, for one organisation: an entity's own id is its entity; a table with `entity_id` gives
 * it (only when that entity is the organisation's); a bill is named by its supplier. Unknown ids get nulls.
 */
export async function factsOf(pool: pg.Pool, organisationId: string, ids: readonly string[]): Promise<Map<string, RecordFacts>> {
  const columns = await columnsOf(pool);
  const out = new Map<string, RecordFacts>();
  const byTable = new Map<string, string[]>();
  for (const id of new Set(ids)) {
    const table = tableOf(id);
    out.set(id, { type: table, entityId: null, label: null, creatorId: null });
    if (table !== null && columns.has(table)) byTable.set(table, [...(byTable.get(table) ?? []), id]);
  }
  for (const [table, list] of byTable) {
    const cols = columns.get(table) ?? new Set<string>();
    const label = LABEL_COLUMNS.find((c) => cols.has(c));
    const entity = table === "entity" ? "t.id" : cols.has("entity_id") ? "t.entity_id" : "NULL";
    const owner = table === "entity" || cols.has("entity_id") ? `e.organisation_id = $2` : cols.has("organisation_id") ? `t.organisation_id = $2` : table === "organisation" ? `t.id = $2` : "false";
    const name = table === "bill" ? "s.name" : label === undefined ? "NULL" : `t.${label}::text`;
    const creatorCol = CREATOR_COLUMNS.find((c) => cols.has(c));
    const creator = creatorCol === undefined ? "NULL" : `t.${creatorCol}::text`;
    const joins = `${entity === "NULL" ? "" : `LEFT JOIN entity e ON e.id = ${entity}`} ${table === "bill" ? "LEFT JOIN supplier s ON s.id = t.supplier_id" : ""}`;
    // `table` and the column names come from the schema itself (TABLE_OF_PREFIX, information_schema), never from input.
    const rows = await pool.query<{ id: string; entity_id: string | null; label: string | null; creator: string | null }>(
      `SELECT t.id, ${entity} AS entity_id, ${name} AS label, ${creator} AS creator FROM "${table}" t ${joins} WHERE t.id = ANY($1::text[]) AND ${owner}`,
      [list, organisationId],
    );
    for (const r of rows.rows) out.set(r.id, { type: table, entityId: r.entity_id, label: r.label, creatorId: r.creator });
  }
  return out;
}

/** Names of the given entities and people of one organisation. */
export async function namesOf(pool: pg.Pool, organisationId: string, ids: readonly string[]): Promise<Map<string, string>> {
  const rows = await pool.query<{ id: string; name: string }>(
    `SELECT id, name FROM entity WHERE organisation_id = $2 AND id = ANY($1::text[])
     UNION ALL SELECT id, name FROM person WHERE organisation_id = $2 AND id = ANY($1::text[])`,
    [[...new Set(ids)], organisationId],
  );
  return new Map(rows.rows.map((r) => [r.id, r.name]));
}
