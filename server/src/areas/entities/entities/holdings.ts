import type pg from "pg";

/**
 * What an entity holds (rule 10: "an entity that holds anything cannot be deleted"; rule 6: the home currency is
 * fixed once it holds an amount). Every store of the database that names an entity is asked, found by its column
 * name, so a store another part adds later is asked too: no list to keep in step.
 */
const ENTITY_COLUMNS = ["entity_id", "from_entity_id", "to_entity_id", "second_entity_id", "parent_entity_id", "home_entity_id", "primary_entity_id"];

/** The stores whose rows carry an amount of the entity (rule 6). */
export const AMOUNT_STORES = ["movement", "bill", "expense", "pay_back", "invoice", "payment_order", "purchase_order", "budget_line", "document"];

type Db = Pick<pg.Pool, "query"> | pg.PoolClient;
const ident = (name: string): string => `"${name.replace(/"/g, '""')}"`;

async function entityColumns(db: Db): Promise<Array<{ table: string; column: string }>> {
  const r = await db.query<{ table_name: string; column_name: string }>(
    `SELECT c.table_name, c.column_name FROM information_schema.columns c JOIN information_schema.tables t
       ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
     WHERE c.table_schema = current_schema() AND c.column_name = ANY($1::text[]) ORDER BY c.table_name, c.column_name`,
    [ENTITY_COLUMNS],
  );
  return r.rows.map((row) => ({ table: row.table_name, column: row.column_name }));
}

/** Each store holding rows of the entity, with its count. `only` limits the stores asked. */
export async function holdingsOf(db: Db, entityId: string, only?: readonly string[]): Promise<Array<{ store: string; count: number }>> {
  const cols = (await entityColumns(db)).filter((c) => only === undefined || only.includes(c.table));
  if (cols.length === 0) return [];
  const parts = cols.map((c, i) => `SELECT ${i} AS i, count(*)::int AS n FROM ${ident(c.table)} WHERE ${ident(c.column)} = $1`);
  const r = await db.query<{ i: number; n: number }>(parts.join(" UNION ALL "), [entityId]);
  const byStore = new Map<string, number>();
  for (const row of r.rows) {
    const store = cols[row.i]!.table;
    if (row.n > 0) byStore.set(store, (byStore.get(store) ?? 0) + row.n);
  }
  return [...byStore.entries()].map(([store, count]) => ({ store, count }));
}
