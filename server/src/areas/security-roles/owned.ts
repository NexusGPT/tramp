import type pg from "pg";
import { notFound } from "../../core/scope.js";

/** The tables whose ids a body of this area may name, each checked against the caller's organisation. */
export type OwnedTable = "role" | "person" | "department" | "location" | "people_group";

/**
 * Every id of the list is a row of this organisation, else 404 not_found with the core's own body, exactly like a
 * missing record (never `invalid`: an answer must not tell another organisation's id from a made-up one).
 */
export async function requireOwned(db: pg.Pool | pg.PoolClient, organisationId: string, table: OwnedTable, ids: ReadonlyArray<string | null | undefined>): Promise<void> {
  const wanted = [...new Set(ids.filter((x): x is string => typeof x === "string"))];
  if (wanted.length === 0) return;
  const removed = table === "person" ? ` AND status <> 'removed'` : "";
  const found = await db.query(`SELECT id FROM ${table} WHERE organisation_id = $1 AND id = ANY($2::text[])${removed}`, [organisationId, wanted]);
  if ((found.rowCount ?? 0) !== wanted.length) throw notFound();
}
