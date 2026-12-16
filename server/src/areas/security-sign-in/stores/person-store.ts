import type { CoreDatabase } from "../../../core/index.js";
import { iso, storeCall } from "./store-call.js";

/** The person a sign-in email names, with what sign-in needs to know. */
export interface SignInPerson {
  id: string;
  organisationId: string;
  name: string;
  email: string;
  status: string;
  roleKey: string;
}

/** F4, H4: a removed or inactive (deactivated, SCIM included) person signs in by no method and keeps no session. */
export const isActive = (p: Pick<SignInPerson, "status">): boolean => p.status !== "removed" && p.status !== "inactive";

/**
 * The same pick as version 1's session opener (server/src/core/session.ts PERSON_OF_EMAIL): a row that is not
 * removed nor inactive, active first, then the oldest. Null for an email no organisation knows.
 */
export async function personOfEmail(db: CoreDatabase, email: string): Promise<SignInPerson | null> {
  const r = (
    await db.pool.query<{ id: string; organisation_id: string; name: string; email: string; status: string; role: string }>(
      `SELECT id, organisation_id, name, email, status, role FROM person WHERE lower(email) = lower($1) AND status NOT IN ('removed', 'inactive')
       ORDER BY (status = 'active') DESC, created_at, id LIMIT 1`,
      [email.trim()],
    )
  ).rows[0];
  return r ? { id: r.id, organisationId: r.organisation_id, name: r.name, email: r.email, status: r.status, roleKey: r.role } : null;
}

export async function personById(db: CoreDatabase, scope: { organisationId: string; personId: string }): Promise<SignInPerson | null> {
  const r = (
    await db.pool.query<{ id: string; organisation_id: string; name: string; email: string; status: string; role: string }>(
      `SELECT id, organisation_id, name, email, status, role FROM person WHERE id = $1 AND organisation_id = $2`,
      [scope.personId, scope.organisationId],
    )
  ).rows[0];
  return r ? { id: r.id, organisationId: r.organisation_id, name: r.name, email: r.email, status: r.status, roleKey: r.role } : null;
}

/**
 * The person of an id the CORE proved (the sign-in step after the email code): the core already matched the email,
 * so this read has no organisation to scope by; it never takes an id from a request.
 */
export async function personOfProvenId(db: CoreDatabase, personId: string): Promise<SignInPerson | null> {
  const r = (
    await db.pool.query<{ id: string; organisation_id: string; name: string; email: string; status: string; role: string }>(
      `SELECT id, organisation_id, name, email, status, role FROM person WHERE id = $1`,
      [personId],
    )
  ).rows[0];
  return r ? { id: r.id, organisationId: r.organisation_id, name: r.name, email: r.email, status: r.status, roleKey: r.role } : null;
}

/** person.second_step_reset_at: a version 1 column this area needs (core seam, SEC-16). */
export async function secondStepResetAt(db: CoreDatabase, personId: string): Promise<string | null> {
  return storeCall("person.second_step_reset_at", async () => {
    const r = (await db.pool.query<{ at: Date | null }>(`SELECT second_step_reset_at AS at FROM person WHERE id = $1`, [personId])).rows[0];
    return iso(r?.at ?? null);
  });
}

/** Rule of SEC-19 and SEC-21: a reset removes the person's apps and trusts, and stamps the reset time. One transaction. */
export async function resetSecondStep(db: CoreDatabase, scope: { organisationId: string; personId: string }, now: string): Promise<void> {
  await storeCall("person.second_step_reset_at", async () => {
    const client = await db.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`UPDATE person SET second_step_reset_at = $3 WHERE id = $1 AND organisation_id = $2`, [scope.personId, scope.organisationId, now]);
      await client.query(`DELETE FROM authenticator WHERE person_id = $1 AND organisation_id = $2`, [scope.personId, scope.organisationId]);
      await client.query(`UPDATE trusted_device SET revoked_at = $3 WHERE person_id = $1 AND organisation_id = $2 AND revoked_at IS NULL`, [
        scope.personId,
        scope.organisationId,
        now,
      ]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
}

/** Ends every session of the person's sign-in account (SEC-12). Returns how many sessions ended. */
export async function endEverySession(db: CoreDatabase, email: string): Promise<number> {
  const r = await db.pool.query(`DELETE FROM "session" WHERE "userId" IN (SELECT id FROM "user" WHERE lower(email) = lower($1))`, [email]);
  return r.rowCount ?? 0;
}
