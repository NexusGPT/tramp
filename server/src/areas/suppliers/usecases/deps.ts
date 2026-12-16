import type pg from "pg";
import { appendEvent } from "../../../core/index.js";
import type { CoreDatabase } from "../../../core/index.js";
import type { Session } from "../../../ports/context.js";
import type { Ports, ServerEnv } from "../../../ports/index.js";

/**
 * What every use case of this part receives: the service's database, the checked session and the ports. Built by
 * the route handlers from the core's call state (http/deps.ts); tests build it from openDatabase.
 */
export interface Deps {
  db: CoreDatabase;
  session: Session;
  ports: Ports;
  env: ServerEnv;
}

/** The open routes of the supplier form have no session. */
export interface OpenDeps {
  db: CoreDatabase;
  ports: Ports;
  env: ServerEnv;
}

/** Runs `work` in one transaction: COMMIT on success, ROLLBACK and rethrow on any error. */
export async function inTransaction<T>(pool: pg.Pool, work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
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

/** One event-log row of a write the core does not log itself (an open form answer, a job, an approval's effect). */
export async function logEvent(db: CoreDatabase, e: { organisationId: string; personId: string | null; action: string; recordId: string; at: string; detail?: Record<string, string | number | boolean | null> }): Promise<void> {
  await appendEvent(db, e);
}
