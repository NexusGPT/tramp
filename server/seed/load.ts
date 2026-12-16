import type pg from "pg";
import type { TableRows } from "./rows.js";

/**
 * Every table the seed empties before it loads: the 15 stores, the person-entity link, the records beside the
 * stores (0002) and the sign-in library's tables (a seeded database starts with nobody signed in).
 * A table that does not exist yet (a database before 0002) is skipped; a missing STORE table stops the seed.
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

async function insert(client: pg.Client, t: TableRows): Promise<number> {
  const perRow = t.columns.length;
  const chunk = Math.max(1, Math.floor(MAX_PARAMS / perRow));
  for (let start = 0; start < t.rows.length; start += chunk) {
    const rows = t.rows.slice(start, start + chunk);
    const values = rows.map((_, i) => `(${t.columns.map((__, j) => `$${i * perRow + j + 1}`).join(", ")})`).join(",\n");
    const sql = `INSERT INTO "${t.table}" (${t.columns.map((c) => `"${c}"`).join(", ")}) VALUES ${values}`;
    try {
      await client.query(sql, rows.flat());
    } catch (err) {
      const e = err as { message?: string; detail?: string; constraint?: string };
      throw new Error(`insert into ${t.table} failed: ${e.message ?? String(err)}${e.detail ? ` (${e.detail})` : ""}${e.constraint ? ` [${e.constraint}]` : ""}`);
    }
  }
  return t.rows.length;
}

/**
 * Empties the tables and loads the rows, in ONE transaction: a failure leaves the database as it was.
 * A database holding an organisation the seed did not create (a copy in use, a sign-up) is refused, unless the
 * caller passes `replaceOthers`: the seed refuses to run when the database holds companies it did not
 * create.
 */
export async function resetAndLoad(
  client: pg.Client,
  tables: TableRows[],
  seedOrganisations: readonly string[],
  replaceOthers: boolean,
): Promise<{ emptied: string[]; loaded: Record<string, number> }> {
  const present = await existingTables(client);
  const missing = STORE_TABLES.filter((t) => !present.has(t));
  if (missing.length > 0) throw new Error(`the database has no ${missing.join(", ")}: run \`npm run migrate\` first`);
  const emptied = [...STORE_TABLES, ...SIDE_TABLES.filter((t) => present.has(t))];
  const loaded: Record<string, number> = {};
  await client.query("BEGIN");
  try {
    // Locked first, so a sign-up between this read and the TRUNCATE cannot slip in.
    await client.query("LOCK TABLE organisation IN ACCESS EXCLUSIVE MODE");
    const others = (await client.query<{ name: string }>("SELECT name FROM organisation WHERE NOT (id = ANY($1)) ORDER BY name", [seedOrganisations])).rows;
    if (others.length > 0 && !replaceOthers) {
      throw new Error(`refused: the database holds ${others.length} organisation(s) the seed did not create (${others.slice(0, 3).map((o) => o.name).join(", ")}${others.length > 3 ? ", …" : ""}). ` +
        "Their rows would be deleted. Use an empty database, or run `npm run seed -- --replace-other-companies` to delete them.");
    }
    // CASCADE: the version 2 tables of migration 0003 hold foreign keys into these stores, so they are emptied with them
    // (the version 2 demo rows are loaded after this, by npm run seed:v2).
    await client.query(`TRUNCATE ${emptied.map((t) => `"${t}"`).join(", ")} CASCADE`);
    for (const t of tables) loaded[t.table] = await insert(client, t);
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  }
  return { emptied, loaded };
}
