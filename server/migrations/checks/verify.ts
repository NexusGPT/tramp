/**
 * Verification of a migrated database, run from server/ after `npm run migrate`:
 *   TRAMP_DATABASE_URL=… npx tsx migrations/checks/verify.ts
 * 1. contract → Drizzle: each store record of contracts/src/stores.ts (field names in snake_case; Money x =
 *    x_cents + x_currency; person.access = role + whole_organisation; open_item.reason = reason_*), plus
 *    ADDED_COLUMNS, equals the columns of its table in src/db/schema.ts; each service record of
 *    contracts/src/service-records.ts (0002) equals its table the same way.
 * 2. Drizzle → live: tables, columns (order, type, NOT NULL, default present), primary keys, unique
 *    constraints, foreign keys and indexes of the database equal src/db/schema.ts.
 * 3. Better Auth (emailOTP + bearer, the plugins api-auth plans) finds nothing to create or add.
 * 4. migrations/checks/0001_stores.check.sql: every behaviour row is true (it rolls back).
 * Prints one line per difference; exit 1 on any. The database is opened through databaseConfig(env): TLS
 * follows TRAMP_DATABASE_SSL / TRAMP_DATABASE_CA like the service (docs/HOSTING.md).
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SERVICE_RECORDS, STORES } from "@tramp/contracts";
import { getMigrations } from "better-auth/db/migration";
import { bearer, emailOTP } from "better-auth/plugins";
import { getTableConfig, type PgTable } from "drizzle-orm/pg-core";
import pg from "pg";
import { ADDED_COLUMNS, ALL_TABLES, SERVICE_TABLES, STORE_TABLES, type StoreTable } from "../../src/db/schema.js";
import { V2_TABLES } from "../../src/db/schema-v2/tables.js";
import { databaseConfig } from "../../src/ports/database.js";
import { readEnv } from "../../src/ports/env.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const problems: string[] = [];
const fail = (line: string) => problems.push(line);

// ---------- 1. contract → Drizzle ----------
type AnySchema = { def: { type: string }; shape?: Record<string, AnySchema>; options?: AnySchema[]; unwrap?: () => AnySchema };
const snake = (s: string) => s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const unwrapNullable = (s: AnySchema): AnySchema => (s.def.type === "nullable" && s.unwrap ? unwrapNullable(s.unwrap()) : s);
function objectOf(s: AnySchema): Record<string, AnySchema> {
  const u = unwrapNullable(s);
  if (u.def.type === "object" && u.shape) return u.shape;
  if (u.def.type === "union" && u.options?.[0]) return objectOf(u.options[0]);
  throw new Error(`not an object schema: ${u.def.type}`);
}
const isMoney = (s: AnySchema) => {
  const u = unwrapNullable(s);
  return u.def.type === "object" && u.shape !== undefined && Object.keys(u.shape).sort().join() === "cents,currency";
};
function contractColumns(store: string, record: unknown): string[] {
  const cols: string[] = [];
  for (const [key, field] of Object.entries(objectOf(record as AnySchema))) {
    const name = snake(key);
    if (isMoney(field)) cols.push(`${name}_cents`, `${name}_currency`);
    else if (store === "person" && key === "access") cols.push("role", "whole_organisation");
    else if (store === "open_item" && key === "reason") cols.push(...Object.keys(objectOf(field)).map((k) => `reason_${snake(k)}`));
    else cols.push(name);
  }
  return cols;
}
const sorted = (a: readonly string[]) => [...a].sort().join(",");
if (sorted(Object.keys(STORES)) !== sorted(Object.keys(STORE_TABLES))) {
  fail(`store list: contract [${sorted(Object.keys(STORES))}] vs Drizzle [${sorted(Object.keys(STORE_TABLES))}]`);
}
for (const store of Object.keys(STORE_TABLES) as StoreTable[]) {
  compareColumns(store, [...contractColumns(store, STORES[store]), ...(ADDED_COLUMNS[store] ?? [])], STORE_TABLES[store]);
}
if (sorted(Object.keys(SERVICE_RECORDS)) !== sorted(Object.keys(SERVICE_TABLES))) {
  fail(`service records: contract [${sorted(Object.keys(SERVICE_RECORDS))}] vs Drizzle [${sorted(Object.keys(SERVICE_TABLES))}]`);
}
for (const name of Object.keys(SERVICE_TABLES) as (keyof typeof SERVICE_TABLES)[]) {
  compareColumns(name, contractColumns(name, SERVICE_RECORDS[name]), SERVICE_TABLES[name]);
}
function compareColumns(name: string, expected: string[], table: PgTable): void {
  const declared = getTableConfig(table).columns.map((c) => c.name);
  if (sorted(expected) !== sorted(declared)) {
    fail(`contract→Drizzle ${name}: missing [${expected.filter((c) => !declared.includes(c))}] extra [${declared.filter((c) => !expected.includes(c))}]`);
  }
}

// ---------- 2. Drizzle → live ----------
const SQL_TYPE: Record<string, string> = {
  text: "text", boolean: "bool", bigint: "int8", integer: "int4", smallint: "int2", date: "date",
  "timestamp with time zone": "timestamptz", jsonb: "jsonb", "text[]": "_text",
};
interface Shape {
  columns: string[]; // name:type:notnull:default
  primaryKey: string;
  uniques: string[]; // sorted column list
  foreignKeys: string[]; // cols->table(cols) ondelete
  indexes: string[]; // names
}
function declaredShape(table: PgTable): Shape {
  const c = getTableConfig(table);
  const uniques = [
    ...c.columns.filter((col) => col.isUnique).map((col) => col.name),
    ...c.uniqueConstraints.map((u) => u.columns.map((col) => col.name).join(",")),
  ];
  const pkCols = c.columns.filter((col) => col.primary).map((col) => col.name);
  const pk = c.primaryKeys[0] ? c.primaryKeys[0].columns.map((col) => col.name) : pkCols;
  return {
    columns: c.columns.map((col) => `${col.name}:${SQL_TYPE[col.getSQLType()] ?? col.getSQLType()}:${col.notNull}:${col.hasDefault}`),
    primaryKey: pk.join(","),
    uniques: uniques.sort(),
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
try {
  const ON_DELETE: Record<string, string> = { a: "no action", r: "restrict", c: "cascade", n: "set null", d: "set default" };
  const cols = await db.query<{ t: string; c: string; ty: string; nn: boolean; d: boolean }>(`
    SELECT table_name AS t, column_name AS c, udt_name AS ty, is_nullable = 'NO' AS nn, column_default IS NOT NULL AS d
    FROM information_schema.columns WHERE table_schema = current_schema() AND table_name <> 'schema_migration'
    ORDER BY table_name, ordinal_position`);
  const cons = await db.query<{ t: string; type: string; cols: string; ft: string | null; fcols: string | null; del: string }>(`
    SELECT cl.relname AS t, co.contype AS type,
           (SELECT string_agg(a.attname, ',' ORDER BY k.ord) FROM unnest(co.conkey) WITH ORDINALITY k(n, ord)
              JOIN pg_attribute a ON a.attrelid = co.conrelid AND a.attnum = k.n) AS cols,
           fcl.relname AS ft,
           (SELECT string_agg(a.attname, ',' ORDER BY k.ord) FROM unnest(co.confkey) WITH ORDINALITY k(n, ord)
              JOIN pg_attribute a ON a.attrelid = co.confrelid AND a.attnum = k.n) AS fcols,
           co.confdeltype AS del
    FROM pg_constraint co JOIN pg_class cl ON cl.oid = co.conrelid JOIN pg_namespace ns ON ns.oid = cl.relnamespace
    LEFT JOIN pg_class fcl ON fcl.oid = co.confrelid
    WHERE ns.nspname = current_schema() AND co.contype IN ('p', 'u', 'f')`);
  const idx = await db.query<{ t: string; i: string }>(`
    SELECT tablename AS t, indexname AS i FROM pg_indexes i WHERE schemaname = current_schema()
      AND NOT EXISTS (SELECT 1 FROM pg_constraint co WHERE co.conindid = (quote_ident(i.schemaname) || '.' || quote_ident(i.indexname))::regclass)`);

  const live = new Map<string, Shape>();
  const shapeOf = (t: string) => {
    if (!live.has(t)) live.set(t, { columns: [], primaryKey: "", uniques: [], foreignKeys: [], indexes: [] });
    return live.get(t)!;
  };
  for (const r of cols.rows) shapeOf(r.t).columns.push(`${r.c}:${r.ty}:${r.nn}:${r.d}`);
  for (const r of cons.rows) {
    if (r.t === "schema_migration") continue;
    const s = shapeOf(r.t);
    if (r.type === "p") s.primaryKey = r.cols;
    if (r.type === "u") s.uniques.push(r.cols);
    if (r.type === "f") s.foreignKeys.push(`${r.cols}->${r.ft}(${r.fcols}) ${ON_DELETE[r.del]}`);
  }
  for (const r of idx.rows) if (r.t !== "schema_migration") shapeOf(r.t).indexes.push(r.i);
  for (const s of live.values()) {
    s.uniques.sort();
    s.foreignKeys.sort();
    s.indexes.sort();
  }

  for (const [key, table] of Object.entries(ALL_TABLES)) {
    const name = getTableConfig(table).name;
    const want = declaredShape(table);
    const got = live.get(name);
    if (!got) {
      fail(`Drizzle→live: table ${name} (${key}) is missing in the database`);
      continue;
    }
    for (const part of ["columns", "primaryKey", "uniques", "foreignKeys", "indexes"] as const) {
      const a = JSON.stringify(got[part]);
      const b = JSON.stringify(want[part]);
      if (a !== b) fail(`Drizzle→live ${name}.${part}: database ${a} vs Drizzle ${b}`);
    }
  }
  const declaredNames = new Set(Object.values(ALL_TABLES).map((t) => getTableConfig(t).name));
  // The version 2 tables (migration 0003) are declared by schema-v2 and checked by schema-v2/verify-v2.ts, not here.
  const v2Names = new Set(Object.values(V2_TABLES).map((t) => getTableConfig(t).name));
  for (const t of live.keys()) if (!declaredNames.has(t) && !v2Names.has(t)) fail(`Drizzle→live: table ${t} exists but is not declared`);

  // ---------- 3. Better Auth finds its tables complete ----------
  const pool = new pg.Pool({ connectionString: config.connectionString, ssl: config.ssl });
  pool.on("error", (err) => fail(`Better Auth check: idle connection lost: ${err.message}`));
  try {
    const ba = await getMigrations({ database: pool, plugins: [emailOTP({ async sendVerificationOTP() {} }), bearer()] });
    if (ba.toBeCreated.length > 0 || ba.toBeAdded.length > 0) {
      fail(`Better Auth would still create [${ba.toBeCreated.map((t) => t.table)}] and add [${ba.toBeAdded.map((t) => `${t.table}(${Object.keys(t.fields)})`)}]`);
    }
  } finally {
    await pool.end();
  }

  // ---------- 4. behaviour checks ----------
  let rows: { name: string; ok: boolean }[] = [];
  try {
    const results = (await db.query(readFileSync(join(HERE, "0001_stores.check.sql"), "utf8"))) as unknown as pg.QueryResult[];
    rows = results.flatMap((r) => (r.fields?.some((f) => f.name === "ok") ? (r.rows as { name: string; ok: boolean }[]) : []));
  } catch (error) {
    await db.query("ROLLBACK");
    fail(`behaviour check stopped: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (rows.length === 0) fail("behaviour check returned no rows");
  for (const r of rows) {
    console.log(`${r.ok ? "ok  " : "FAIL"} ${r.name}`);
    if (!r.ok) fail(`behaviour: ${r.name}`);
  }

  if (problems.length === 0) {
    console.log(`verify clean: ${Object.keys(STORE_TABLES).length} store tables and ${Object.keys(SERVICE_TABLES).length} service tables match the contract; ${[...live.keys()].filter((t) => !v2Names.has(t)).length} live tables match the ${declaredNames.size} Drizzle tables; Better Auth has nothing to add; ${rows.length} behaviour checks true`);
  } else {
    for (const p of problems) console.log(`DIFF ${p}`);
    process.exitCode = 1;
  }
} finally {
  await db.end();
}
