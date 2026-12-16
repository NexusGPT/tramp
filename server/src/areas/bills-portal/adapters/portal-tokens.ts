/**
 * The portal's secret tokens: a portal session (audience `portal`) and a profile share link. Each is 32 random bytes
 * (base64url, 43 characters) that only its holder sees; the database keeps its SHA-256 (hex), never the token
 * (bill-pay.md: "open (token hash, end date)"). A session is a `portal_session` row, never a row of the sign-in
 * library's `session` table: a portal token opens no organisation route, and a person's token opens no portal route.
 * A share link's hash is `profile_share.token_sha256` (written by usecases/profile-shares.ts).
 */
import { createHash, randomBytes } from "node:crypto";
import type pg from "pg";
import type { Sql } from "./portal-people.js";

export const newToken = (): string => randomBytes(32).toString("base64url");
export const tokenHash = (token: string): string => createHash("sha256").update(token).digest("hex");
/** A value that cannot be one of these tokens is refused before any query. */
export const tokenShaped = (token: string): boolean => /^[A-Za-z0-9_-]{20,200}$/.test(token);

export interface StoredSession {
  email: string;
  portalPersonIds: string[];
  supplierIds: string[];
}

/** Stores a new portal session for what the sign-in found; returns the token (shown once). */
export async function storeSession(sql: Sql, input: StoredSession & { expiresAt: Date; now: Date }): Promise<string> {
  const token = newToken();
  await sql.query(
    `INSERT INTO portal_session (token_sha256, email, portal_person_ids, supplier_ids, expires_at, created_at) VALUES ($1, $2, $3::text[], $4::text[], $5, $6)`,
    [tokenHash(token), input.email, input.portalPersonIds, input.supplierIds, input.expiresAt, input.now],
  );
  return token;
}

/** The live session of a token, or null (unknown, revoked or expired). */
export async function sessionOfToken(sql: Sql, token: string, now: Date): Promise<StoredSession | null> {
  if (!tokenShaped(token)) return null;
  const row = (
    await sql.query<{ email: string; portal_person_ids: string[]; supplier_ids: string[] }>(
      `SELECT email, portal_person_ids, supplier_ids FROM portal_session WHERE token_sha256 = $1 AND revoked_at IS NULL AND expires_at > $2`,
      [tokenHash(token), now],
    )
  ).rows[0];
  return row ? { email: row.email, portalPersonIds: row.portal_person_ids, supplierIds: row.supplier_ids } : null;
}

/**
 * Inside a transaction: revokes every live session of a portal person, or holding a supplier, or (both given) of that
 * person holding that supplier; returns how many.
 */
export async function endSessions(tx: pg.PoolClient, of: { portalPersonId?: string; supplierId?: string }, at: string): Promise<number> {
  const ended = await tx.query(
    `UPDATE portal_session SET revoked_at = $3 WHERE revoked_at IS NULL
       AND ($1::text IS NULL OR $1 = ANY (portal_person_ids)) AND ($2::text IS NULL OR $2 = ANY (supplier_ids))`,
    [of.portalPersonId ?? null, of.supplierId ?? null, at],
  );
  return ended.rowCount ?? 0;
}
