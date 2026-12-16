import type { JobContext } from "../../../jobs/context.js";

/**
 * One run of a job at a time across every copy of the service on one database (two schedulers, a run that overlaps
 * the next tick): a session advisory lock held on a dedicated connection for the whole run. A run that finds the lock
 * taken does nothing and says so; the next tick catches up. Two runs therefore never ask the AI twice, never send a
 * notice twice, never link a movement twice.
 */
export async function oneRunAtATime<T>(job: JobContext, name: string, work: () => Promise<T>): Promise<T | { skipped: "another run holds the lock" }> {
  const client = await job.db.pool.connect();
  try {
    const got = await client.query<{ got: boolean }>(`SELECT pg_try_advisory_lock(hashtext($1)) AS got`, [`job:${name}`]);
    if (got.rows[0]?.got !== true) return { skipped: "another run holds the lock" };
    try {
      return await work();
    } finally {
      await client.query(`SELECT pg_advisory_unlock(hashtext($1))`, [`job:${name}`]);
    }
  } finally {
    client.release();
  }
}
