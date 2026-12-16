import type pg from "pg";
import { brusselsDateTime } from "../../../ports/clock.js";
import { asTextArray } from "../domain/basics.js";

/**
 * The `auth_code` store (developer-platform.md 5.4, beside the stores, keyed by the code's SHA-256), table of 0003.
 * `scopes` is text[]; asTextArray also reads an older text column, so a copy at either migration works.
 */
type Db = Pick<pg.Pool | pg.PoolClient, "query">;

export interface AuthCodeRow {
  codeSha256: string;
  organisationId: string;
  appId: string;
  personId: string;
  redirectUri: string;
  scopes: string[];
  access: "full" | "read_only";
  state: string;
  pkceChallenge: string | null;
  expiresAt: string;
  usedAt: string | null;
}

const COLUMNS = "code_sha256, organisation_id, app_id, person_id, redirect_uri, scopes, access, state, pkce_challenge, expires_at, used_at";

interface Raw {
  code_sha256: string; organisation_id: string; app_id: string; person_id: string; redirect_uri: string; scopes: string | string[];
  access: AuthCodeRow["access"]; state: string; pkce_challenge: string | null; expires_at: Date; used_at: Date | null;
}

const toRow = (r: Raw): AuthCodeRow => ({
  codeSha256: r.code_sha256, organisationId: r.organisation_id, appId: r.app_id, personId: r.person_id, redirectUri: r.redirect_uri,
  scopes: asTextArray(r.scopes), access: r.access, state: r.state, pkceChallenge: r.pkce_challenge, expiresAt: brusselsDateTime(r.expires_at),
  usedAt: r.used_at === null ? null : brusselsDateTime(r.used_at),
});

export async function insertAuthCode(db: Db, c: AuthCodeRow): Promise<void> {
  await db.query(`INSERT INTO auth_code (${COLUMNS}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [
    c.codeSha256, c.organisationId, c.appId, c.personId, c.redirectUri, c.scopes, c.access, c.state, c.pkceChallenge, c.expiresAt, c.usedAt,
  ]);
}

/** The code row by its hash, locked for the token request's one transaction (one use: `used_at`, like `tap_token`). */
export async function lockAuthCode(db: Db, codeSha256: string): Promise<AuthCodeRow | null> {
  const res = await db.query<Raw>(`SELECT ${COLUMNS} FROM auth_code WHERE code_sha256 = $1 FOR UPDATE`, [codeSha256]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

export async function markAuthCodeUsed(db: Db, codeSha256: string, at: string): Promise<void> {
  await db.query(`UPDATE auth_code SET used_at = $2 WHERE code_sha256 = $1`, [codeSha256, at]);
}

/** True when the named table exists in this database (a store-less route answers 501 until its table lands). */
export async function tableExists(db: Db, table: string): Promise<boolean> {
  const res = await db.query<{ t: string | null }>(`SELECT to_regclass($1)::text AS t`, [`public.${table}`]);
  return res.rows[0]?.t !== null && res.rows[0]?.t !== undefined;
}
