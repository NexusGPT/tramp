import type { V2 } from "@tramp/contracts";
import type pg from "pg";
import { brusselsDateTime } from "../../../ports/clock.js";

/**
 * The `dev_token` table: THE one store of developer, MCP, CLI and agent tokens (registry 6). Only the SHA-256 of a
 * token is stored. A token is found by its hash (the authentication itself); every other statement names the
 * organisation.
 */
type Db = Pick<pg.Pool | pg.PoolClient, "query">;

const COLUMNS = `id, organisation_id, app_id, agent_id, link_id, acts_as, kind, prefix, token_sha256, scopes, read_only,
  parent_refresh_id, expires_at, revoked_at, last_used_at`;

interface Row {
  id: string; organisation_id: string; app_id: string | null; agent_id: string | null; link_id: string | null;
  acts_as: string | null; kind: string | null; prefix: string; token_sha256: string; scopes: string[]; read_only: boolean;
  parent_refresh_id: string | null; expires_at: Date | null; revoked_at: Date | null; last_used_at: Date | null;
}

const instant = (d: Date | null): string | null => (d === null ? null : brusselsDateTime(d));

function toToken(r: Row): V2.DevToken {
  return {
    id: r.id, organisationId: r.organisation_id, appId: r.app_id, agentId: r.agent_id, linkId: r.link_id, actsAs: r.acts_as,
    kind: r.kind, prefix: r.prefix, tokenSha256: r.token_sha256, scopes: r.scopes, readOnly: r.read_only,
    parentRefreshId: r.parent_refresh_id, expiresAt: instant(r.expires_at), revokedAt: instant(r.revoked_at), lastUsedAt: instant(r.last_used_at),
  };
}

export async function insertToken(db: Db, t: V2.DevToken): Promise<V2.DevToken> {
  const res = await db.query<Row>(
    `INSERT INTO dev_token (${COLUMNS}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING ${COLUMNS}`,
    [t.id, t.organisationId, t.appId, t.agentId, t.linkId, t.actsAs, t.kind, t.prefix, t.tokenSha256, t.scopes, t.readOnly,
      t.parentRefreshId, t.expiresAt, t.revokedAt, t.lastUsedAt],
  );
  return toToken(res.rows[0] as Row);
}

export async function tokenByHash(db: Db, sha: string, lock = false): Promise<V2.DevToken | null> {
  const res = await db.query<Row>(`SELECT ${COLUMNS} FROM dev_token WHERE token_sha256 = $1${lock ? " FOR UPDATE" : ""}`, [sha]);
  return res.rows[0] ? toToken(res.rows[0]) : null;
}

export async function touchToken(db: Db, organisationId: string, id: string, at: string): Promise<void> {
  await db.query(`UPDATE dev_token SET last_used_at = $3 WHERE organisation_id = $1 AND id = $2`, [organisationId, id, at]);
}

/** Ends one token only (a rotated refresh token: the access tokens it made live on to their own end). */
export async function revokeOne(db: Db, organisationId: string, id: string, at: string): Promise<void> {
  await db.query(`UPDATE dev_token SET revoked_at = $3 WHERE organisation_id = $1 AND id = $2 AND revoked_at IS NULL`, [organisationId, id, at]);
}

/** Ends one token, and every access token a refresh token made (`parent_refresh_id`). Answers how many ended. */
export async function revokeTokenAndChildren(db: Db, organisationId: string, id: string, at: string): Promise<number> {
  const res = await db.query(
    `UPDATE dev_token SET revoked_at = $3 WHERE organisation_id = $1 AND revoked_at IS NULL AND (id = $2 OR parent_refresh_id = $2)`,
    [organisationId, id, at],
  );
  return res.rowCount ?? 0;
}

/** Ends every live token of one app (rotate secret, revoke all, pause, terminate). */
export async function revokeTokensOfApp(db: Db, organisationId: string, appId: string, at: string): Promise<number> {
  const res = await db.query(`UPDATE dev_token SET revoked_at = $3 WHERE organisation_id = $1 AND app_id = $2 AND revoked_at IS NULL`, [organisationId, appId, at]);
  return res.rowCount ?? 0;
}

/** Ends every live token of one AI tool link (DEV-34: a revoked link ends every `dev_token` of the link). */
export async function revokeTokensOfLink(db: Db, organisationId: string, linkId: string, at: string): Promise<number> {
  const res = await db.query(`UPDATE dev_token SET revoked_at = $3 WHERE organisation_id = $1 AND link_id = $2 AND revoked_at IS NULL`, [organisationId, linkId, at]);
  return res.rowCount ?? 0;
}

/** Live tokens of one app: count and last use, for the app page ("tokens alive"). */
export async function liveTokensOfApp(db: Db, organisationId: string, appId: string, now: string): Promise<{ count: number; lastUsedAt: string | null }> {
  const res = await db.query<{ n: string; last: Date | null }>(
    `SELECT count(*) AS n, max(last_used_at) AS last FROM dev_token
     WHERE organisation_id = $1 AND app_id = $2 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > $3)`,
    [organisationId, appId, now],
  );
  const row = res.rows[0];
  return { count: Number(row?.n ?? 0), lastUsedAt: instant(row?.last ?? null) };
}
