import type { CoreDatabase } from "../../../core/index.js";
import { idWith, iso, storeCall } from "./store-call.js";

/** sign_in (sgi_): every sign-in attempt; protect_token: the hashed "This was not me" link of an alert. */
export interface SignInRecord {
  organisationId: string;
  personId: string | null;
  method: string;
  secondStep: "none" | "authenticator" | "email_code" | "passkey" | "iphone" | "provider";
  ip: string;
  place: string | null;
  network: string | null;
  device: string;
  deviceHash: string | null;
  newDevice: boolean;
  result: "ok" | "refused" | "locked";
  at: string;
}

export async function recordSignIn(db: CoreDatabase, r: SignInRecord): Promise<string> {
  const id = idWith("sgi");
  await storeCall("sign_in", () =>
    db.pool.query(
      `INSERT INTO sign_in (id, organisation_id, person_id, method, second_step, ip, place, network, device, device_hash, new_device, result, at, alert_sent_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NULL)`,
      [id, r.organisationId, r.personId, r.method, r.secondStep, r.ip, r.place, r.network, r.device, r.deviceHash, r.newDevice, r.result, r.at],
    ),
  );
  return id;
}

/** Refused sign-ins of a person since an instant (the risk signal of rule R11). */
export async function refusedSince(db: CoreDatabase, personId: string, since: string): Promise<number> {
  return storeCall("sign_in", async () =>
    Number((await db.pool.query<{ n: string }>(`SELECT count(*) AS n FROM sign_in WHERE person_id = $1 AND result <> 'ok' AND at > $2`, [personId, since])).rows[0]?.n ?? 0),
  );
}

export async function markAlertSent(db: CoreDatabase, signInId: string, at: string): Promise<void> {
  await storeCall("sign_in", () => db.pool.query(`UPDATE sign_in SET alert_sent_at = $2 WHERE id = $1`, [signInId, at]));
}

export async function addProtectToken(
  db: CoreDatabase,
  input: { tokenSha256: string; organisationId: string; personId: string; signInId: string; expiresAt: string },
): Promise<void> {
  await storeCall("protect_token", () =>
    db.pool.query(`INSERT INTO protect_token (token_sha256, organisation_id, person_id, sign_in_id, expires_at, used_at) VALUES ($1, $2, $3, $4, $5, NULL)`, [
      input.tokenSha256,
      input.organisationId,
      input.personId,
      input.signInId,
      input.expiresAt,
    ]),
  );
}

export interface ProtectRow {
  organisationId: string;
  personId: string;
  signInId: string;
  expiresAt: string;
  usedAt: string | null;
}

export async function protectTokenOf(db: CoreDatabase, tokenSha256: string): Promise<ProtectRow | null> {
  return storeCall("protect_token", async () => {
    const r = (
      await db.pool.query<{ organisation_id: string; person_id: string; sign_in_id: string; expires_at: Date; used_at: Date | null }>(
        `SELECT organisation_id, person_id, sign_in_id, expires_at, used_at FROM protect_token WHERE token_sha256 = $1`,
        [tokenSha256],
      )
    ).rows[0];
    return r ? { organisationId: r.organisation_id, personId: r.person_id, signInId: r.sign_in_id, expiresAt: iso(r.expires_at) ?? "", usedAt: iso(r.used_at) } : null;
  });
}

/** Uses a link once: true only for the call that set used_at (two clicks at once: one wins). */
export async function useProtectToken(db: CoreDatabase, tokenSha256: string, now: string): Promise<boolean> {
  return storeCall("protect_token", async () => {
    const r = await db.pool.query(`UPDATE protect_token SET used_at = $2 WHERE token_sha256 = $1 AND used_at IS NULL AND expires_at > $2`, [tokenSha256, now]);
    return (r.rowCount ?? 0) > 0;
  });
}

/** The countries (place) and network providers of a person's sign-ins that opened (R11's "new country / network"). */
export async function placesSeen(db: CoreDatabase, personId: string): Promise<{ places: string[]; networks: string[] }> {
  return storeCall("sign_in", async () => {
    const r = await db.pool.query<{ places: string[] | null; networks: string[] | null }>(
      `SELECT array_agg(DISTINCT place) FILTER (WHERE place IS NOT NULL) AS places, array_agg(DISTINCT network) FILTER (WHERE network IS NOT NULL) AS networks
       FROM sign_in WHERE person_id = $1 AND result = 'ok'`,
      [personId],
    );
    return { places: r.rows[0]?.places ?? [], networks: r.rows[0]?.networks ?? [] };
  });
}
