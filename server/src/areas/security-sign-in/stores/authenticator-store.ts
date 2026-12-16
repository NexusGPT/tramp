import type { CoreDatabase } from "../../../core/index.js";
import { idWith, iso, storeCall } from "./store-call.js";

/** authenticator (tot_): one authenticator app of one person. The secret is sealed and never returned. */
export interface AuthenticatorView {
  id: string;
  name: string;
  secretLast4: string;
  createdAt: string;
  lastUsedAt: string | null;
}

const STORE = "authenticator";
type Row = { id: string; name: string; secret_last4: string; created_at: Date; last_used_at: Date | null };
const view = (r: Row): AuthenticatorView => ({ id: r.id, name: r.name, secretLast4: r.secret_last4, createdAt: iso(r.created_at) ?? "", lastUsedAt: iso(r.last_used_at) });

export async function listAuthenticators(db: CoreDatabase, scope: { organisationId: string; personId: string }): Promise<AuthenticatorView[]> {
  return storeCall(STORE, async () =>
    (
      await db.pool.query<Row>(
        `SELECT id, name, secret_last4, created_at, last_used_at FROM authenticator WHERE organisation_id = $1 AND person_id = $2 ORDER BY created_at, id`,
        [scope.organisationId, scope.personId],
      )
    ).rows.map(view),
  );
}

/**
 * Adds one app inside a transaction that first locks the person's rows, so two calls at once cannot both pass the
 * limit check. Returns null when the person already holds `max` apps (the caller answers 409 "at most 5 apps").
 */
export async function addAuthenticator(
  db: CoreDatabase,
  input: { organisationId: string; personId: string; name: string; sealedSecret: string; secretLast4: string; now: string; max: number },
): Promise<AuthenticatorView | null> {
  return storeCall(STORE, async () => {
    const client = await db.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`SELECT id FROM person WHERE id = $1 AND organisation_id = $2 FOR UPDATE`, [input.personId, input.organisationId]);
      const held = Number((await client.query<{ n: string }>(`SELECT count(*) AS n FROM authenticator WHERE person_id = $1`, [input.personId])).rows[0]?.n ?? 0);
      if (held >= input.max) {
        await client.query("ROLLBACK");
        return null;
      }
      const row = (
        await client.query<Row>(
          `INSERT INTO authenticator (id, organisation_id, person_id, name, secret_ciphertext, secret_last4, created_at, last_used_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, NULL) RETURNING id, name, secret_last4, created_at, last_used_at`,
          [idWith("tot"), input.organisationId, input.personId, input.name, input.sealedSecret, input.secretLast4, input.now],
        )
      ).rows[0];
      await client.query("COMMIT");
      return row ? view(row) : null;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
}

/** The sealed secrets of a person's apps (to check a code). */
export async function sealedSecretsOf(db: CoreDatabase, scope: { organisationId: string; personId: string }): Promise<Array<{ id: string; sealed: string }>> {
  return storeCall(STORE, async () =>
    (
      await db.pool.query<{ id: string; secret_ciphertext: string }>(`SELECT id, secret_ciphertext FROM authenticator WHERE organisation_id = $1 AND person_id = $2`, [
        scope.organisationId,
        scope.personId,
      ])
    ).rows.map((r) => ({ id: r.id, sealed: r.secret_ciphertext })),
  );
}

export async function markAuthenticatorUsed(db: CoreDatabase, id: string, now: string): Promise<void> {
  await storeCall(STORE, () => db.pool.query(`UPDATE authenticator SET last_used_at = $2 WHERE id = $1`, [id, now]));
}

/** Renames or removes one app of the person; false when no such app is theirs (the caller answers 404). */
export async function changeAuthenticator(
  db: CoreDatabase,
  input: { organisationId: string; personId: string; id: string; rename: string | null },
): Promise<boolean> {
  return storeCall(STORE, async () => {
    const args = [input.id, input.organisationId, input.personId];
    const done =
      input.rename === null
        ? await db.pool.query(`DELETE FROM authenticator WHERE id = $1 AND organisation_id = $2 AND person_id = $3`, args)
        : await db.pool.query(`UPDATE authenticator SET name = $4 WHERE id = $1 AND organisation_id = $2 AND person_id = $3`, [...args, input.rename]);
    return (done.rowCount ?? 0) > 0;
  });
}
