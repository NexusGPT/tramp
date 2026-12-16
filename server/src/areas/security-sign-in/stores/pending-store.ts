import type { CoreDatabase } from "../../../core/index.js";
import { iso, storeCall } from "./store-call.js";

/**
 * pending_sign_in: a first step that waits for its second step ("pending" auth of section 6). The pending token is
 * handed out once; only its SHA-256 is kept. Wrong codes count here and lock the pending sign-in (rule of SEC-15).
 */
const STORE = "pending_sign_in";

export interface PendingRow {
  organisationId: string;
  personId: string;
  method: string;
  deviceHash: string | null;
  device: string;
  ip: string;
  expiresAt: string;
  wrongCodes: number;
  lockedUntil: string | null;
  codeSha256: string | null;
  codeExpiresAt: string | null;
}

export async function addPending(db: CoreDatabase, tokenSha256: string, p: Omit<PendingRow, "wrongCodes" | "lockedUntil" | "codeSha256" | "codeExpiresAt">): Promise<void> {
  await storeCall(STORE, () =>
    db.pool.query(
      `INSERT INTO pending_sign_in (token_sha256, organisation_id, person_id, method, device_hash, device, ip, expires_at, wrong_codes, locked_until, code_sha256, code_expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0, NULL, NULL, NULL)`,
      [tokenSha256, p.organisationId, p.personId, p.method, p.deviceHash, p.device, p.ip, p.expiresAt],
    ),
  );
}

/** The pending sign-in of a token, or null when unknown or past its expiry. */
export async function pendingOf(db: CoreDatabase, tokenSha256: string, now: string): Promise<PendingRow | null> {
  return storeCall(STORE, async () => {
    const r = (await db.pool.query<Record<string, unknown>>(`SELECT * FROM pending_sign_in WHERE token_sha256 = $1 AND expires_at > $2`, [tokenSha256, now])).rows[0];
    if (!r) return null;
    return {
      organisationId: String(r["organisation_id"]),
      personId: String(r["person_id"]),
      method: String(r["method"]),
      deviceHash: (r["device_hash"] as string | null) ?? null,
      device: String(r["device"]),
      ip: String(r["ip"]),
      expiresAt: iso(r["expires_at"] as Date) ?? "",
      wrongCodes: Number(r["wrong_codes"] ?? 0),
      lockedUntil: iso((r["locked_until"] as Date | null) ?? null),
      codeSha256: (r["code_sha256"] as string | null) ?? null,
      codeExpiresAt: iso((r["code_expires_at"] as Date | null) ?? null),
    };
  });
}

/** The token hashes of a person's pending sign-ins (F3: the one an approval belongs to is found by its derived id). */
export async function pendingHashesOf(db: CoreDatabase, personId: string): Promise<string[]> {
  return storeCall(STORE, async () => (await db.pool.query<{ h: string }>(`SELECT token_sha256 AS h FROM pending_sign_in WHERE person_id = $1`, [personId])).rows.map((r) => r.h));
}

export async function setPendingCode(db: CoreDatabase, tokenSha256: string, input: { codeSha256: string; expiresAt: string }): Promise<void> {
  await storeCall(STORE, () => db.pool.query(`UPDATE pending_sign_in SET code_sha256 = $2, code_expires_at = $3 WHERE token_sha256 = $1`, [tokenSha256, input.codeSha256, input.expiresAt]));
}

/** Ends a pending sign-in (used once). True only for the call that removed it. */
export async function endPending(db: CoreDatabase, tokenSha256: string): Promise<boolean> {
  return storeCall(STORE, async () => ((await db.pool.query(`DELETE FROM pending_sign_in WHERE token_sha256 = $1`, [tokenSha256])).rowCount ?? 0) > 0);
}

/** N3, SEC-20: a sign-in refused on the iPhone can only report "refused" until it expires (no step finishes it). */
export async function markPhoneRefused(db: CoreDatabase, tokenSha256: string): Promise<void> {
  await storeCall(STORE, () => db.pool.query(`UPDATE pending_sign_in SET method = 'phone_refused', code_sha256 = NULL, code_expires_at = NULL WHERE token_sha256 = $1`, [tokenSha256]));
}
