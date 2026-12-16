import type { CoreDatabase } from "../../../core/index.js";
import { idWith, iso, storeCall } from "./store-call.js";

/** passkey (pky_): one WebAuthn credential of one person. The public key is stored as base64; a credential id is unique. */
export interface PasskeyRow {
  id: string;
  organisationId: string;
  personId: string;
  credentialId: string;
  publicKey: string;
  counter: number;
  transports: string[];
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
}

const STORE = "passkey";
type Row = { id: string; organisation_id: string; person_id: string; credential_id: string; public_key: string; counter: string; transports: string[]; name: string; created_at: Date; last_used_at: Date | null };
const COLS = "id, organisation_id, person_id, credential_id, public_key, counter, transports, name, created_at, last_used_at";
const view = (r: Row): PasskeyRow => ({
  id: r.id,
  organisationId: r.organisation_id,
  personId: r.person_id,
  credentialId: r.credential_id,
  publicKey: r.public_key,
  counter: Number(r.counter),
  transports: r.transports,
  name: r.name,
  createdAt: iso(r.created_at) ?? "",
  lastUsedAt: iso(r.last_used_at),
});

export async function passkeysOf(db: CoreDatabase, scope: { organisationId: string; personId: string }): Promise<PasskeyRow[]> {
  return storeCall(STORE, async () => (await db.pool.query<Row>(`SELECT ${COLS} FROM passkey WHERE organisation_id = $1 AND person_id = $2 ORDER BY created_at`, [scope.organisationId, scope.personId])).rows.map(view));
}

/** The credential a sign-in answer names, whoever owns it (the caller checks the owner). */
export async function passkeyByCredentialId(db: CoreDatabase, credentialId: string): Promise<PasskeyRow | null> {
  return storeCall(STORE, async () => {
    const r = (await db.pool.query<Row>(`SELECT ${COLS} FROM passkey WHERE credential_id = $1`, [credentialId])).rows[0];
    return r ? view(r) : null;
  });
}

/** Adds a passkey; null when the credential is registered already (the unique key answers). */
export async function insertPasskey(
  db: CoreDatabase,
  p: { organisationId: string; personId: string; credentialId: string; publicKey: string; counter: number; transports: string[]; name: string; now: string },
): Promise<PasskeyRow | null> {
  return storeCall(STORE, async () => {
    const r = await db.pool.query<Row>(
      `INSERT INTO passkey (id, organisation_id, person_id, credential_id, public_key, counter, transports, name, created_at, last_used_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NULL) ON CONFLICT (credential_id) DO NOTHING RETURNING ${COLS}`,
      [idWith("pky"), p.organisationId, p.personId, p.credentialId, p.publicKey, p.counter, p.transports, p.name, p.now],
    );
    const row = r.rows[0];
    return row ? view(row) : null;
  });
}

/**
 * Moves the sign counter forward, only when it GROWS (compare and set): two answers with one counter, or a cloned
 * key behind the stored count, change nothing and return false.
 */
export async function advanceCounter(db: CoreDatabase, id: string, input: { from: number; to: number; now: string }): Promise<boolean> {
  return storeCall(STORE, async () => {
    const r = await db.pool.query(`UPDATE passkey SET counter = $3, last_used_at = $4 WHERE id = $1 AND counter = $2 AND $3 > $2`, [id, input.from, input.to, input.now]);
    return (r.rowCount ?? 0) > 0;
  });
}

/** A counter that stays 0 (an authenticator that keeps none): only last_used_at moves. */
export async function markPasskeyUsed(db: CoreDatabase, id: string, now: string): Promise<void> {
  await storeCall(STORE, () => db.pool.query(`UPDATE passkey SET last_used_at = $2 WHERE id = $1`, [id, now]));
}

export async function deletePasskey(db: CoreDatabase, scope: { organisationId: string; personId: string; id: string }): Promise<boolean> {
  return storeCall(STORE, async () => ((await db.pool.query(`DELETE FROM passkey WHERE id = $1 AND organisation_id = $2 AND person_id = $3`, [scope.id, scope.organisationId, scope.personId])).rowCount ?? 0) > 0);
}
