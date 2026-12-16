/**
 * `npm run migrate` applies every pending migration of server/migrations/ to TRAMP_DATABASE_URL.
 * `npm run migrate -- status` lists them; `npm run migrate -- down` reverses the LAST applied one
 * (destructive: its tables and their rows are dropped; only on a throwaway copy or with an approval in hand).
 *
 * Migrations: `NNNN_name.sql` (up) beside `NNNN_name.down.sql` (its reversal). The SQL files are the source
 * of the DDL (triggers and checks included); src/db/schema.ts is the Drizzle mirror the code queries with,
 * and migrations/checks/verify.ts proves the two agree. Each file runs in ONE transaction with its
 * bookkeeping row, under an advisory lock, so two runners never apply the same file twice. The record of
 * applied files is the table `schema_migration` (id, checksum, applied_at). An applied file whose text
 * changed stops the run: a migration is never edited after it ran on a shared database; write the next one.
 * The database is opened through databaseConfig(env), like the service: TLS follows TRAMP_DATABASE_SSL and
 * TRAMP_DATABASE_CA, never the URL's sslmode alone (docs/HOSTING.md); the URL never reaches the log.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { databaseConfig, type DatabaseConfig } from "../src/ports/database.js";
import { readEnv } from "../src/ports/env.js";

const MIGRATIONS_DIR = dirname(fileURLToPath(import.meta.url));
const LOCK_KEY = 7_102_026; // pg_advisory_lock key of the migration runner
const UP = /^(\d{4}_[a-z0-9_]+)\.sql$/;

export interface Migration {
  id: string;
  upFile: string;
  downFile: string;
  checksum: string;
}

export function listMigrations(dir = MIGRATIONS_DIR): Migration[] {
  const files = readdirSync(dir);
  return files
    .map((f) => UP.exec(f))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => {
      const id = m[1]!;
      const downFile = `${id}.down.sql`;
      if (!files.includes(downFile)) throw new Error(`migration ${id} has no reversal ${downFile}`);
      const upFile = join(dir, `${id}.sql`);
      return { id, upFile, downFile: join(dir, downFile), checksum: sha256(readFileSync(upFile, "utf8")) };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/** Opens one connection with the settings' TLS decision; NOTICE messages stay quiet. */
export async function connect(config: DatabaseConfig): Promise<pg.Client> {
  const client = new pg.Client({ connectionString: config.connectionString, ssl: config.ssl });
  client.on("notice", () => undefined);
  await client.connect();
  return client;
}

async function inTransaction(db: pg.Client, work: () => Promise<void>): Promise<void> {
  await db.query("BEGIN");
  try {
    await work();
    await db.query("COMMIT");
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  }
}

async function applied(db: pg.Client): Promise<Map<string, string>> {
  await db.query(`CREATE TABLE IF NOT EXISTS schema_migration (
    id         text PRIMARY KEY,
    checksum   text NOT NULL,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`);
  const { rows } = await db.query<{ id: string; checksum: string }>("SELECT id, checksum FROM schema_migration ORDER BY id");
  return new Map(rows.map((r) => [r.id, r.checksum]));
}

async function countTables(db: pg.Client): Promise<number> {
  const { rows } = await db.query<{ n: string }>(
    "SELECT count(*) AS n FROM information_schema.tables WHERE table_schema = current_schema() AND table_name <> 'schema_migration'",
  );
  return Number(rows[0]!.n);
}

async function up(db: pg.Client, migrations: Migration[]): Promise<void> {
  const done = await applied(db);
  for (const m of migrations) {
    const sum = done.get(m.id);
    if (sum !== undefined && sum !== m.checksum) {
      throw new Error(`migration ${m.id} changed after it was applied (checksum differs): write a new migration instead`);
    }
  }
  const pending = migrations.filter((m) => !done.has(m.id));
  const before = await countTables(db);
  if (pending.length === 0) {
    console.log(`nothing to apply: ${done.size} migration(s) already applied, ${before} tables`);
    return;
  }
  for (const m of pending) {
    await inTransaction(db, async () => {
      await db.query(readFileSync(m.upFile, "utf8"));
      await db.query("INSERT INTO schema_migration (id, checksum) VALUES ($1, $2)", [m.id, m.checksum]);
    });
    console.log(`applied ${m.id}`);
  }
  console.log(`tables: ${before} before, ${await countTables(db)} after`);
}

async function down(db: pg.Client, migrations: Migration[]): Promise<void> {
  const done = await applied(db);
  const unknown = [...done.keys()].filter((id) => !migrations.some((m) => m.id === id));
  if (unknown.length > 0) throw new Error(`applied migrations without a file here: ${unknown.join(", ")}`);
  const last = [...migrations].reverse().find((m) => done.has(m.id));
  if (!last) {
    console.log("nothing to reverse");
    return;
  }
  const before = await countTables(db);
  await inTransaction(db, async () => {
    await db.query(readFileSync(last.downFile, "utf8"));
    await db.query("DELETE FROM schema_migration WHERE id = $1", [last.id]);
  });
  console.log(`reversed ${last.id}; tables: ${before} before, ${await countTables(db)} after`);
}

async function status(db: pg.Client, migrations: Migration[]): Promise<void> {
  const done = await applied(db);
  for (const m of migrations) console.log(`${done.has(m.id) ? "applied" : "pending"} ${m.id}`);
}

async function main(): Promise<void> {
  const config = databaseConfig(readEnv(process.env));
  if (config === null) throw new Error("TRAMP_DATABASE_URL is not set");
  const command = process.argv[2] ?? "up";
  const actions = { up, down, status } as const;
  if (!(command in actions)) throw new Error(`unknown command '${command}': use up, down or status`);
  const migrations = listMigrations();
  const db = await connect(config);
  console.log(`database TLS: ${config.sslMode} (from the ${config.sslFrom})`);
  try {
    // session-level lock: a second runner waits here, then finds the work done
    await db.query("SELECT pg_advisory_lock($1)", [LOCK_KEY]);
    await actions[command as keyof typeof actions](db, migrations);
  } finally {
    await db.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((error: unknown) => {
    console.error(`migrate: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
