import type pg from "pg";

type Db = Pick<pg.Pool, "query"> | pg.PoolClient;
const ident = (name: string): string => `"${name.replace(/"/g, '""')}"`;

/**
 * Every (store, column) that points at a record of `target` (movement or document): the foreign keys to it, plus any
 * column named like its id in a store that has no key yet. A record pointed at is linked (paired, a duplicate, a
 * payment order, an expense...) and is never re-filed to another entity: its links name the old one.
 */
export async function recordLinks(db: Db, target: "movement" | "document"): Promise<Array<{ table: string; column: string }>> {
  const r = await db.query<{ tbl: string; col: string }>(
    `SELECT c.conrelid::regclass::text AS tbl, a.attname AS col FROM pg_constraint c
       JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
      WHERE c.contype = 'f' AND c.confrelid = $1::text::regclass
     UNION
     SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name <> $1::text AND column_name ~ ('(^|_)' || $1::text || '_id$')
     ORDER BY 1, 2`,
    [target],
  );
  return r.rows.map((row) => ({ table: row.tbl, column: row.col }));
}

/** The SQL condition "record <alias> is linked to nothing", for the links found. */
export function unlinkedCondition(links: ReadonlyArray<{ table: string; column: string }>, alias = "m"): string {
  if (links.length === 0) return "TRUE";
  return links.map((l) => `NOT EXISTS (SELECT 1 FROM ${ident(l.table)} x WHERE x.${ident(l.column)} = ${alias}.id)`).join(" AND ");
}
