import { drizzle } from "drizzle-orm/node-postgres";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "../db/schema.js";
import { databaseConfig } from "../ports/database.js";
import { ApiFailure } from "../ports/http.js";
import type { ServerEnv } from "../ports/env.js";

/**
 * tramp's own database, opened ONCE per service through `databaseConfig(env)` (docs/HOSTING.md: TLS is decided
 * by the settings, never by the URL alone). Nothing connects at boot: the first query does, so the service boots
 * with no database reachable and /health stays the place that says so (backend-crew "Boot resilience").
 *
 * - `pool`: node-postgres, for parameterised SQL (`pool.query(text, values)`) and transactions (`pool.connect()`).
 * - `orm`: Drizzle over the same pool with the typed tables of src/db/schema.ts (Better Auth's adapter takes it).
 */
export interface CoreDatabase {
  pool: pg.Pool;
  orm: NodePgDatabase<typeof schema>;
  close(): Promise<void>;
}

/** [proposed] How long a call waits for a free connection of the pool before it answers busy (svc-bills-pay review, risk 4). */
export const POOL_WAIT_MS = 5_000;
/** [proposed] The retry time a busy answer gives. */
export const POOL_BUSY_RETRY_SECONDS = 5;
const POOL_TIMEOUT = "timeout exceeded when trying to connect"; // node-postgres' own text when the wait runs out

/** True for node-postgres' "no connection within the wait time" (the pool is full, or the database is slow to accept). */
export function isPoolBusy(error: unknown): boolean {
  return error instanceof Error && error.message.includes(POOL_TIMEOUT);
}

/** Opens the pool, or null when this copy has no TRAMP_DATABASE_URL. `max` and `waitMs` are for tests. */
export function openDatabase(
  env: Pick<ServerEnv, "TRAMP_DATABASE_URL" | "TRAMP_DATABASE_SSL" | "TRAMP_DATABASE_CA">,
  log: (message: string, err: Error) => void,
  opts: { max?: number; waitMs?: number } = {},
): CoreDatabase | null {
  const config = databaseConfig(env);
  if (config === null) return null;
  const pool = new pg.Pool({ connectionString: config.connectionString, ssl: config.ssl, connectionTimeoutMillis: opts.waitMs ?? POOL_WAIT_MS, ...(opts.max === undefined ? {} : { max: opts.max }) });
  // An idle connection the database drops must not end the process (docs/DIGEST.md trap 15).
  pool.on("error", (err) => log("database pool: an idle connection failed", err));
  let closed = false;
  return {
    pool,
    orm: drizzle(pool, { schema }),
    close: async () => {
      if (closed) return;
      closed = true;
      await pool.end();
    },
  };
}

/** The database a call needs; a copy without one answers 500 with the reason in the log and the body. */
export function requireDatabase(db: CoreDatabase | null): CoreDatabase {
  if (db === null) throw new ApiFailure("internal", "this copy of tramp has no database: set TRAMP_DATABASE_URL (docs/HOSTING.md)");
  return db;
}

/** Runs `work` in one transaction on one connection: COMMIT on success, ROLLBACK (and rethrow) on any error. */
export async function withTransaction<T>(db: CoreDatabase, work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
