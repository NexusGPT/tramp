import type pg from "pg";
import type { TableRows } from "../rows.js";
import { v2TableNames } from "./kit.js";

/**
 * Empties every table of versions 1 and 2 and loads the rows, in ONE transaction: a failure leaves the database as
 * it was. Migration 0003's tables point at version 1's stores, so a TRUNCATE of the stores alone is refused
 * ("cannot truncate a table referenced in a foreign key constraint"); this one names every version 1 and 2
 * table in the same TRUNCATE, so what it empties is listed, not cascaded. A database holding an organisation the seed did not
 * create is refused unless the caller passes `replaceOthers`, as version 1's seed does.
 */
const STORE_TABLES = [
  "organisation", "entity", "person", "person_entity", "connection", "supplier", "movement", "document", "pair",
  "open_item", "request", "duplicate", "bill", "approval", "payment_order", "event_log",
];
const SIDE_TABLES = ["device_registration", "tap_token", "sign_in_lockout", "stored_file", "user", "session", "account", "verification"];
/** Most parameters in one INSERT (Postgres allows 65,535). */
const MAX_PARAMS = 30_000;

async function existingTables(client: pg.Client): Promise<Set<string>> {
  const res = await client.query<{ table_name: string }>(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'",
  );
  return new Set(res.rows.map((r) => r.table_name));
}

/** Inserts the rows in chunks; `ignoreExisting` keeps a row whose key already exists (the step loader is idempotent). */
export async function insertRows(client: pg.Client, t: TableRows, ignoreExisting = false): Promise<number> {
  const perRow = t.columns.length;
  const chunk = Math.max(1, Math.floor(MAX_PARAMS / perRow));
  for (let start = 0; start < t.rows.length; start += chunk) {
    const rows = t.rows.slice(start, start + chunk);
    const values = rows.map((_, i) => `(${t.columns.map((__, j) => `$${i * perRow + j + 1}`).join(", ")})`).join(",\n");
    const sql = `INSERT INTO "${t.table}" (${t.columns.map((c) => `"${c}"`).join(", ")}) VALUES ${values}${ignoreExisting ? " ON CONFLICT DO NOTHING" : ""}`;
    try {
      await client.query(sql, rows.flat());
    } catch (err) {
      const e = err as { message?: string; detail?: string; constraint?: string };
      throw new Error(`insert into ${t.table} failed: ${e.message ?? String(err)}${e.detail ? ` (${e.detail})` : ""}${e.constraint ? ` [${e.constraint}]` : ""}`);
    }
  }
  return t.rows.length;
}

/** The tables to empty plus every table whose foreign key points at one of them, to a fixed point: a TRUNCATE must name
 * them all (e.g. 0004's payment_order_bill points at payment_order and bill), so what is emptied stays listed, never cascaded. */
async function withReferencing(client: pg.Client, names: string[], present: Set<string>): Promise<string[]> {
  const out = new Set(names);
  for (;;) {
    const r = await client.query<{ t: string }>(
      "SELECT DISTINCT c.conrelid::regclass::text AS t FROM pg_constraint c WHERE c.contype = 'f' AND c.confrelid::regclass::text = ANY($1)",
      [[...out]],
    );
    const before = out.size;
    for (const row of r.rows) {
      const name = row.t.replace(/^"|"$/g, "");
      if (present.has(name)) out.add(name);
    }
    if (out.size === before) return [...out];
  }
}

export async function resetAndLoadAll(
  client: pg.Client,
  tables: TableRows[],
  seedOrganisations: readonly string[],
  replaceOthers: boolean,
): Promise<{ emptied: number; loaded: Record<string, number> }> {
  const present = await existingTables(client);
  const v2 = v2TableNames();
  const missing = [...STORE_TABLES, ...v2].filter((t) => !present.has(t));
  if (missing.length > 0) throw new Error(`the database has no ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? ", …" : ""}: run \`npm run migrate\` first`);
  const emptied = await withReferencing(client, [...STORE_TABLES, ...SIDE_TABLES.filter((t) => present.has(t)), ...v2], present);
  const loaded: Record<string, number> = {};
  await client.query("BEGIN");
  try {
    await client.query("LOCK TABLE organisation IN ACCESS EXCLUSIVE MODE");
    const others = (await client.query<{ name: string }>("SELECT name FROM organisation WHERE NOT (id = ANY($1)) ORDER BY name", [seedOrganisations])).rows;
    if (others.length > 0 && !replaceOthers) {
      throw new Error(`refused: the database holds ${others.length} organisation(s) the seed did not create (${others.slice(0, 3).map((o) => o.name).join(", ")}${others.length > 3 ? ", …" : ""}). ` +
        "Their rows would be deleted. Use an empty database, or run `npm run seed:v2 -- --replace-other-companies` to delete them.");
    }
    await client.query(`TRUNCATE ${emptied.map((t) => `"${t}"`).join(", ")}`);
    for (const t of tables) loaded[t.table] = (loaded[t.table] ?? 0) + (await insertRows(client, t));
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  }
  return { emptied: emptied.length, loaded };
}

/**
 * True when every version 2 table exists; false when none does and the call is the chained `npm run seed`
 * (`--after-v1`). Anything else throws: a partial schema, or no 0003 on a direct `seed:v2`.
 */
export async function hasV2Tables(client: pg.Client, afterV1: boolean): Promise<boolean> {
  const names = v2TableNames();
  const res = await client.query<{ n: string }>("SELECT count(*) AS n FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = ANY($1)", [names]);
  const n = Number(res.rows[0]!.n);
  if (n === names.length) return true;
  if (n === 0 && afterV1) return false;
  throw new Error(`${n} of the ${names.length} version 2 tables exist: run the migrations (npm run migrate) first`);
}
