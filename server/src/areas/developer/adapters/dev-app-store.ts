import type { V2 } from "@tramp/contracts";
import type pg from "pg";
import { brusselsDateTime } from "../../../ports/clock.js";

/**
 * The `dev_app` table (server/migrations/0003_v2_records.sql). Every read and write but the client-id lookup is
 * filtered on the organisation of the caller's session (tenant scope). The client-id lookup IS the authentication
 * of an open token request: it answers the app whatever its organisation, and the caller checks the secret.
 */
type Db = Pick<pg.Pool | pg.PoolClient, "query">;

const COLUMNS = `id, organisation_id, builtin, name, created_by, reach, grant_types, scopes, redirect_uris, client_id,
  secret_sha256, secret_hint, state, approved_by, approved_at, terms_accepted_at, production_application`;

interface Row {
  id: string; organisation_id: string; builtin: string | null; name: string; created_by: string; reach: string | null;
  grant_types: string[]; scopes: string[]; redirect_uris: string[] | null; client_id: string; secret_sha256: string;
  secret_hint: string; state: string | null; approved_by: string | null; approved_at: Date | null; terms_accepted_at: Date;
  production_application: V2.DevApp["productionApplication"];
}

const instant = (d: Date | null): string | null => (d === null ? null : brusselsDateTime(d));

function toApp(r: Row): V2.DevApp {
  return {
    id: r.id, organisationId: r.organisation_id, builtin: r.builtin, name: r.name, createdBy: r.created_by, reach: r.reach,
    grantTypes: r.grant_types, scopes: r.scopes, redirectUris: r.redirect_uris, clientId: r.client_id,
    secretSha256: r.secret_sha256, secretHint: r.secret_hint, state: r.state, approvedBy: r.approved_by,
    approvedAt: instant(r.approved_at), termsAcceptedAt: brusselsDateTime(r.terms_accepted_at), productionApplication: r.production_application,
  };
}

export async function insertApp(db: Db, a: V2.DevApp): Promise<V2.DevApp> {
  const res = await db.query<Row>(
    `INSERT INTO dev_app (${COLUMNS}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING ${COLUMNS}`,
    [a.id, a.organisationId, a.builtin, a.name, a.createdBy, a.reach, a.grantTypes, a.scopes, a.redirectUris, a.clientId,
      a.secretSha256, a.secretHint, a.state, a.approvedBy, a.approvedAt, a.termsAcceptedAt, a.productionApplication],
  );
  return toApp(res.rows[0] as Row);
}

/** One page by id order (keyset: `after` is the last id of the previous page). */
export async function listApps(db: Db, organisationId: string, q: { state: string | null; after: string | null; pageSize: number }): Promise<V2.DevApp[]> {
  const res = await db.query<Row>(
    `SELECT ${COLUMNS} FROM dev_app WHERE organisation_id = $1 AND ($2::text IS NULL OR state = $2) AND ($3::text IS NULL OR id > $3)
     ORDER BY id LIMIT $4`,
    [organisationId, q.state, q.after, q.pageSize],
  );
  return res.rows.map(toApp);
}

export async function getApp(db: Db, organisationId: string, id: string, lock = false): Promise<V2.DevApp | null> {
  const res = await db.query<Row>(`SELECT ${COLUMNS} FROM dev_app WHERE organisation_id = $1 AND id = $2${lock ? " FOR UPDATE" : ""}`, [organisationId, id]);
  return res.rows[0] ? toApp(res.rows[0]) : null;
}

export async function getAppByClientId(db: Db, clientId: string): Promise<V2.DevApp | null> {
  const res = await db.query<Row>(`SELECT ${COLUMNS} FROM dev_app WHERE client_id = $1`, [clientId]);
  return res.rows[0] ? toApp(res.rows[0]) : null;
}

/** Writes the changeable fields of one app of the organisation; answers the row as stored. */
export async function saveApp(db: Db, a: V2.DevApp): Promise<V2.DevApp> {
  const res = await db.query<Row>(
    `UPDATE dev_app SET name = $3, scopes = $4, redirect_uris = $5, secret_sha256 = $6, secret_hint = $7, state = $8,
       approved_by = $9, approved_at = $10, production_application = $11
     WHERE organisation_id = $1 AND id = $2 RETURNING ${COLUMNS}`,
    [a.organisationId, a.id, a.name, a.scopes, a.redirectUris, a.secretSha256, a.secretHint, a.state, a.approvedBy, a.approvedAt, a.productionApplication],
  );
  return toApp(res.rows[0] as Row);
}

/** True when the app id belongs to the organisation (the scope resolver of {appId}). */
export async function appInOrganisation(db: Db, organisationId: string, id: string): Promise<boolean> {
  return (await db.query(`SELECT 1 FROM dev_app WHERE organisation_id = $1 AND id = $2`, [organisationId, id])).rowCount === 1;
}
