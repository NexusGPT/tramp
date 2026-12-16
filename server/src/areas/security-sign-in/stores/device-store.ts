import type { CoreDatabase } from "../../../core/index.js";
import type { DeviceTrust } from "../second-step-rule.js";
import { idWith, iso, storeCall } from "./store-call.js";

/** trusted_device (tdv_): a device whose random token (cookie or Keychain value) a person trusted. Only its hash is kept. */
const STORE = "trusted_device";

/** The newest live trust row of this device for this person, or null. */
export async function trustOf(db: CoreDatabase, input: { organisationId: string; personId: string; deviceHash: string }): Promise<DeviceTrust | null> {
  return storeCall(STORE, async () => {
    const row = (
      await db.pool.query<{ created_at: Date; trusted_until: Date; revoked_at: Date | null }>(
        `SELECT created_at, trusted_until, revoked_at FROM trusted_device WHERE organisation_id = $1 AND person_id = $2 AND device_hash = $3
         ORDER BY created_at DESC LIMIT 1`,
        [input.organisationId, input.personId, input.deviceHash],
      )
    ).rows[0];
    return row ? { trustedAt: iso(row.created_at) ?? "", trustedUntil: iso(row.trusted_until) ?? "", revokedAt: iso(row.revoked_at) } : null;
  });
}

/** Has this person ever signed in from this device (a sign_in row with result ok)? */
export async function deviceSeenBefore(db: CoreDatabase, input: { personId: string; deviceHash: string }): Promise<boolean> {
  return storeCall("sign_in", async () => {
    const r = await db.pool.query(`SELECT 1 FROM sign_in WHERE person_id = $1 AND device_hash = $2 AND result = 'ok' LIMIT 1`, [input.personId, input.deviceHash]);
    return (r.rowCount ?? 0) > 0;
  });
}

export async function trustDevice(
  db: CoreDatabase,
  input: { organisationId: string; personId: string; deviceHash: string; name: string; now: string; until: string },
): Promise<string> {
  const id = idWith("tdv");
  await storeCall(STORE, () =>
    db.pool.query(
      `INSERT INTO trusted_device (id, organisation_id, person_id, device_hash, name, trusted_until, revoked_at, created_at) VALUES ($1, $2, $3, $4, $5, $6, NULL, $7)`,
      [id, input.organisationId, input.personId, input.deviceHash, input.name, input.until, input.now],
    ),
  );
  return id;
}

/** Revokes one trusted device of the person; false when it is not theirs or already revoked (404). */
export async function forgetTrustedDevice(db: CoreDatabase, input: { organisationId: string; personId: string; id: string; now: string }): Promise<boolean> {
  return storeCall(STORE, async () => {
    const r = await db.pool.query(
      `UPDATE trusted_device SET revoked_at = $4 WHERE id = $1 AND organisation_id = $2 AND person_id = $3 AND revoked_at IS NULL`,
      [input.id, input.organisationId, input.personId, input.now],
    );
    return (r.rowCount ?? 0) > 0;
  });
}
