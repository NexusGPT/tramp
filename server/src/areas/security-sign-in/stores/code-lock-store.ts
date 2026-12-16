import type { CoreDatabase } from "../../../core/index.js";
import { idWith, storeCall } from "./store-call.js";

/**
 * H11: wrong second-step and step-up codes count per PERSON. Each try is CLAIMED before its code is checked: under
 * one per-person database lock (an advisory lock held by one transaction), the lock and the count are read and the
 * try is written as a sign_in row (result 'refused', the kind tried in second_step). Tries sent at once therefore
 * queue: once `max` claims stand in the window, the next ones are refused without their code being checked.
 */
export type Claim = { id: string; number: number } | { lockedForMs: number };

export async function claimCodeTry(
  db: CoreDatabase,
  t: { organisationId: string; personId: string; method: string; kind: "authenticator" | "email_code"; ip: string; device: string; deviceHash: string | null; now: string; max: number; lockMs: number },
): Promise<Claim> {
  return storeCall("sign_in", async () => {
    const client = await db.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`tramp-code-lock:${t.personId}`]);
      const nowMs = Date.parse(t.now);
      const last = (await client.query<{ at: Date | null }>(`SELECT max(at) AS at FROM sign_in WHERE person_id = $1 AND result = 'locked'`, [t.personId])).rows[0]?.at ?? null;
      const lockLeft = last === null ? 0 : last.getTime() + t.lockMs - nowMs;
      if (lockLeft > 0) {
        await client.query("COMMIT");
        return { lockedForMs: lockLeft };
      }
      const since = new Date(Math.max(nowMs - t.lockMs, last === null ? 0 : last.getTime())).toISOString();
      const n = Number(
        (await client.query<{ n: string }>(`SELECT count(*) AS n FROM sign_in WHERE person_id = $1 AND result = 'refused' AND second_step <> 'none' AND at > $2`, [t.personId, since])).rows[0]?.n ?? 0,
      );
      if (n >= t.max) {
        await client.query("COMMIT");
        return { lockedForMs: t.lockMs };
      }
      const id = idWith("sgi");
      await client.query(
        `INSERT INTO sign_in (id, organisation_id, person_id, method, second_step, ip, place, network, device, device_hash, new_device, result, at, alert_sent_at)
         VALUES ($1, $2, $3, $4, $5, $6, NULL, NULL, $7, $8, false, 'refused', $9, NULL)`,
        [id, t.organisationId, t.personId, t.method, t.kind, t.ip, t.device, t.deviceHash, t.now],
      );
      await client.query("COMMIT");
      return { id, number: n + 1 };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
}

/** The right code: its claim is withdrawn (a right code is no wrong try). */
export async function withdrawClaim(db: CoreDatabase, id: string): Promise<void> {
  await storeCall("sign_in", () => db.pool.query(`DELETE FROM sign_in WHERE id = $1 AND result = 'refused'`, [id]));
}

/** The try that reaches the limit was wrong: its row locks the person from its own time. */
export async function lockFromClaim(db: CoreDatabase, id: string): Promise<void> {
  await storeCall("sign_in", () => db.pool.query(`UPDATE sign_in SET result = 'locked' WHERE id = $1`, [id]));
}
