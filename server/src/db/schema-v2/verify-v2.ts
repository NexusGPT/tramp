/**
 * Verification of migration 0003_v2_records on a migrated database, run from server/:
 *   TRAMP_DATABASE_URL=… npx tsx src/db/schema-v2/verify-v2.ts
 * 1. contract → map → Drizzle: the tables are V2.V2_RECORDS minus the three with no table (map.ts NOT_A_TABLE);
 *    each table's columns (names, order, NOT NULL) equal the column map of its record.
 * 2. Drizzle → live: tables, columns (order, type, NOT NULL, default present), primary keys, unique constraints,
 *    foreign keys and indexes of the database equal tables.ts, for the 0003 tables.
 * 3. examples: every invented example of contracts/examples/v2/<record>.json parses with its contract schema and
 *    goes into its table as one row (foreign keys paused with session_replication_role, CHECKs kept; needs a
 *    superuser, so it runs only on a throwaway database; rolled back).
 * 4. migrations/checks/0003_v2.check.sql: every behaviour row is true (it rolls back).
 * Prints one line per difference; exit 1 on any.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { V2 } from "@tramp/contracts";
import { getTableConfig, type PgTable } from "drizzle-orm/pg-core";
import pg from "pg";
import { databaseConfig } from "../../ports/database.js";
import { readEnv } from "../../ports/env.js";
import { ident, NOT_A_TABLE, toRow, v2Tables } from "./map.js";
import { V2_TABLES } from "./tables.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const SERVER = join(HERE, "..", "..", "..");
const REPO = join(SERVER, "..");
const problems: string[] = [];
const fail = (line: string) => problems.push(line);
const sorted = (a: readonly string[]) => [...a].sort().join(",");

// ---------- 1. contract → map → Drizzle ----------
const map = v2Tables();
const recordNames = Object.keys(V2.V2_RECORDS).filter((r) => !(r in NOT_A_TABLE));
if (sorted(recordNames) !== sorted(map.map((t) => t.name))) fail(`records vs map: [${sorted(recordNames)}] vs [${sorted(map.map((t) => t.name))}]`);
if (sorted(map.map((t) => t.name)) !== sorted(Object.keys(V2_TABLES))) fail(`map vs Drizzle tables: [${sorted(map.map((t) => t.name))}] vs [${sorted(Object.keys(V2_TABLES))}]`);
for (const t of map) {
  const table = (V2_TABLES as Record<string, PgTable>)[t.name];
  if (!table) continue;
  const declared = getTableConfig(table).columns.map((c) => `${c.name}:${c.notNull}`);
  const expected = t.columns.map((c) => `${c.name}:${c.notNull || c.kind === "id"}`);
  if (declared.join(",") !== expected.join(",")) fail(`map→Drizzle ${t.name}: map [${expected}] vs Drizzle [${declared}]`);
}

// ---------- 2. Drizzle → live ----------
const SQL_TYPE: Record<string, string> = {
  text: "text", boolean: "bool", bigint: "int8", integer: "int4", "double precision": "float8", date: "date",
  "timestamp with time zone": "timestamptz", jsonb: "jsonb", "text[]": "_text", "integer[]": "_int4",
};
interface Shape {
  columns: string[];
  primaryKey: string;
  uniques: string[];
  foreignKeys: string[];
  indexes: string[];
}
function declaredShape(table: PgTable): Shape {
  const c = getTableConfig(table);
  return {
    columns: c.columns.map((col) => `${col.name}:${SQL_TYPE[col.getSQLType()] ?? col.getSQLType()}:${col.notNull}:${col.hasDefault}`),
    primaryKey: [...c.columns.filter((col) => col.primary).map((col) => col.name), ...c.primaryKeys.flatMap((pk) => pk.columns.map((col) => col.name))].join(","),
    uniques: [...c.columns.filter((col) => col.isUnique).map((col) => col.name), ...c.uniqueConstraints.map((u) => u.columns.map((col) => col.name).join(","))].sort(),
    foreignKeys: c.foreignKeys
      .map((fk) => {
        const r = fk.reference();
        return `${r.columns.map((x) => x.name).join(",")}->${getTableConfig(r.foreignTable).name}(${r.foreignColumns.map((x) => x.name).join(",")}) ${fk.onDelete ?? "no action"}`;
      })
      .sort(),
    indexes: c.indexes.map((i) => i.config.name ?? "?").sort(),
  };
}

const config = databaseConfig(readEnv(process.env));
if (config === null) throw new Error("TRAMP_DATABASE_URL is not set");
const db = new pg.Client({ connectionString: config.connectionString, ssl: config.ssl });
db.on("notice", () => undefined);
await db.connect();
let exampleCount = 0;
let uniqueCount = 0;
let behaviourCount = 0;
try {
  const names = map.map((t) => t.name);
  const ON_DELETE: Record<string, string> = { a: "no action", r: "restrict", c: "cascade", n: "set null", d: "set default" };
  const cols = await db.query<{ t: string; c: string; ty: string; nn: boolean; d: boolean }>(
    `SELECT table_name AS t, column_name AS c, udt_name AS ty, is_nullable = 'NO' AS nn, column_default IS NOT NULL AS d
     FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ANY($1) ORDER BY table_name, ordinal_position`,
    [names],
  );
  const cons = await db.query<{ t: string; type: string; cols: string; ft: string | null; fcols: string | null; del: string }>(
    `SELECT cl.relname AS t, co.contype AS type,
            (SELECT string_agg(a.attname, ',' ORDER BY k.ord) FROM unnest(co.conkey) WITH ORDINALITY k(n, ord)
               JOIN pg_attribute a ON a.attrelid = co.conrelid AND a.attnum = k.n) AS cols,
            fcl.relname AS ft,
            (SELECT string_agg(a.attname, ',' ORDER BY k.ord) FROM unnest(co.confkey) WITH ORDINALITY k(n, ord)
               JOIN pg_attribute a ON a.attrelid = co.confrelid AND a.attnum = k.n) AS fcols,
            co.confdeltype AS del
     FROM pg_constraint co JOIN pg_class cl ON cl.oid = co.conrelid JOIN pg_namespace ns ON ns.oid = cl.relnamespace
     LEFT JOIN pg_class fcl ON fcl.oid = co.confrelid
     WHERE ns.nspname = current_schema() AND co.contype IN ('p', 'u', 'f') AND cl.relname = ANY($1)`,
    [names],
  );
  const idx = await db.query<{ t: string; i: string }>(
    `SELECT tablename AS t, indexname AS i FROM pg_indexes i WHERE schemaname = current_schema() AND tablename = ANY($1)
       AND NOT EXISTS (SELECT 1 FROM pg_constraint co WHERE co.conindid = (quote_ident(i.schemaname) || '.' || quote_ident(i.indexname))::regclass)`,
    [names],
  );
  const live = new Map<string, Shape>();
  const shapeOf = (t: string) => {
    if (!live.has(t)) live.set(t, { columns: [], primaryKey: "", uniques: [], foreignKeys: [], indexes: [] });
    return live.get(t)!;
  };
  for (const r of cols.rows) shapeOf(r.t).columns.push(`${r.c}:${r.ty}:${r.nn}:${r.d}`);
  for (const r of cons.rows) {
    const s = shapeOf(r.t);
    if (r.type === "p") s.primaryKey = r.cols;
    if (r.type === "u") s.uniques.push(r.cols);
    if (r.type === "f") s.foreignKeys.push(`${r.cols}->${r.ft}(${r.fcols}) ${ON_DELETE[r.del]}`);
  }
  for (const r of idx.rows) shapeOf(r.t).indexes.push(r.i);
  for (const s of live.values()) {
    s.uniques.sort();
    s.foreignKeys.sort();
    s.indexes.sort();
  }
  for (const [name, table] of Object.entries(V2_TABLES as Record<string, PgTable>)) {
    const want = declaredShape(table);
    const got = live.get(name);
    if (!got) {
      fail(`Drizzle→live: table ${name} is missing in the database`);
      continue;
    }
    for (const part of ["columns", "primaryKey", "uniques", "foreignKeys", "indexes"] as const) {
      const a = JSON.stringify(got[part]);
      const b = JSON.stringify(want[part]);
      if (a !== b) fail(`Drizzle→live ${name}.${part}: database ${a} vs Drizzle ${b}`);
    }
  }

  // ---------- 3. the contract's examples go in ----------
  const su = await db.query<{ su: boolean }>("SELECT rolsuper AS su FROM pg_roles WHERE rolname = current_user");
  if (!su.rows[0]?.su) {
    fail("examples: not run (needs a superuser for session_replication_role; use a throwaway database)");
  } else {
    await db.query("BEGIN");
    try {
      await db.query("SET LOCAL session_replication_role = replica");
      for (const t of map) {
        const file = join(REPO, "contracts", "examples", "v2", `${t.name}.json`);
        const value = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
        const parsed = (V2.V2_RECORDS as Record<string, { safeParse: (v: unknown) => { success: boolean; error?: unknown } }>)[t.name]!.safeParse(value);
        if (!parsed.success) {
          fail(`examples: ${t.name}.json does not parse with its contract schema`);
          continue;
        }
        const row = toRow(t, value);
        const colNames = Object.keys(row);
        await db.query("SAVEPOINT ex");
        try {
          await db.query(
            `INSERT INTO ${t.name} (${colNames.map(ident).join(", ")}) VALUES (${colNames.map((_, i) => `$${i + 1}`).join(", ")})`,
            colNames.map((c) => row[c]),
          );
          await db.query("RELEASE SAVEPOINT ex");
          exampleCount++;
        } catch (error) {
          await db.query("ROLLBACK TO SAVEPOINT ex");
          fail(`examples: ${t.name}.json refused by its table: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      // ---------- 3b. every unique key refuses a copy of its table's example (each key alone) ----------
      for (const t of map) {
        if (!t.prefix) continue;
        const keys = [...t.uniques.map((u) => ({ ...u, where: undefined as string | undefined })), ...t.uniqueIndexes];
        const bare = (c: string) => (/^[a-z_0-9]+$/.test(c) ? c : /\(([a-z_0-9]+)/.exec(c)![1]!);
        for (const k of keys) {
          const value = JSON.parse(readFileSync(join(REPO, "contracts", "examples", "v2", `${t.name}.json`), "utf8")) as Record<string, unknown>;
          const row = toRow(t, value);
          const mine = new Set(k.columns.map(bare));
          // the other keys' columns, when nullable, are null in the copies, so only this key can refuse them
          for (const o of keys) for (const c of o.columns.map(bare)) {
            if (!mine.has(c) && t.columns.find((col) => col.name === c)?.notNull === false) row[c] = null;
          }
          for (const m of (k.where ?? "").matchAll(/([a-z_]+) = '([^']*)'/g)) row[m[1]!] = m[2];
          if (k.where && /^[a-z_]+$/.test(k.where)) row[k.where] = true;
          const cols = Object.keys(row);
          const put = (id: string) => db.query(`INSERT INTO ${t.name} (${cols.map(ident).join(", ")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")})`,
            cols.map((c) => (c === "id" ? id : row[c])));
          await db.query("SAVEPOINT uk");
          let refusedBy: string | null = null;
          try {
            await put(`${t.prefix}_ukcopy01`);
            await put(`${t.prefix}_ukcopy02`);
          } catch (error) {
            const e = error as { code?: string; constraint?: string };
            refusedBy = e.code === "23505" ? (e.constraint ?? "?") : `${e.code}: ${error instanceof Error ? error.message : String(error)}`;
          }
          await db.query("ROLLBACK TO SAVEPOINT uk");
          if (refusedBy === k.name) uniqueCount++;
          else fail(`unique key ${k.name}: a copy of ${t.name}.json was ${refusedBy ? `refused by ${refusedBy}` : "accepted"}`);
        }
      }
    } finally {
      await db.query("ROLLBACK");
    }
  }

  // ---------- 4. behaviour checks ----------
  let rows: { name: string; ok: boolean }[] = [];
  try {
    const results = (await db.query(readFileSync(join(SERVER, "migrations", "checks", "0003_v2.check.sql"), "utf8"))) as unknown as pg.QueryResult[];
    rows = results.flatMap((r) => (r.fields?.some((f) => f.name === "ok") ? (r.rows as { name: string; ok: boolean }[]) : []));
  } catch (error) {
    await db.query("ROLLBACK");
    fail(`behaviour check stopped: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (rows.length === 0) fail("behaviour check returned no rows");
  behaviourCount = rows.length;
  for (const r of rows) {
    console.log(`${r.ok ? "ok  " : "FAIL"} ${r.name}`);
    if (!r.ok) fail(`behaviour: ${r.name}`);
  }

  if (problems.length === 0) {
    console.log(
      `verify-v2 clean: ${map.length} tables match the contract and the Drizzle mirror; ${live.size} live tables match; ${exampleCount} of ${map.length} contract examples go in; ${uniqueCount} unique keys each refuse a copy; ${behaviourCount} behaviour checks true`,
    );
  } else {
    for (const p of problems) console.log(`DIFF ${p}`);
    process.exitCode = 1;
  }
} finally {
  await db.end();
}
