import type pg from "pg";

/**
 * The redirect allowlist of custom MCP clients and gateways (DEV-32): `organisation.allowed_redirect_uris` (text[],
 * migration 0004; developer-platform.md 5.12, ruled 15 Dec 2026). Only this part reads or writes the column.
 */
type Db = Pick<pg.Pool | pg.PoolClient, "query">;

export async function allowedRedirects(db: Db, organisationId: string): Promise<string[]> {
  const r = (await db.query<{ uris: string[] }>(`SELECT allowed_redirect_uris AS uris FROM organisation WHERE id = $1`, [organisationId])).rows[0];
  return r?.uris ?? [];
}

/** Adds one exact address once (a second add of the same address changes nothing); answers the whole list. */
export async function addAllowedRedirect(db: Db, organisationId: string, uri: string): Promise<string[]> {
  const r = (
    await db.query<{ uris: string[] }>(
      `UPDATE organisation SET allowed_redirect_uris = CASE WHEN $2 = ANY(allowed_redirect_uris) THEN allowed_redirect_uris ELSE array_append(allowed_redirect_uris, $2) END
       WHERE id = $1 RETURNING allowed_redirect_uris AS uris`,
      [organisationId, uri],
    )
  ).rows[0];
  return r?.uris ?? [];
}
