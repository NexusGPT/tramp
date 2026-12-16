import type { AccountingProvider, SoftwareLink } from "../../../adapters/accounting/port.js";
import { openCredential } from "../secrets.js";
import type { Db } from "./db.js";

/** One accounting connection as the screens see it (rows of 4.1). Never the secret: only its last 4 characters. */
export interface AccountingConnection {
  id: string;
  organisationId: string;
  entityId: string | null;
  kind: "accounting";
  provider: AccountingProvider;
  state: string;
  label: string;
  remoteCompanyId: string | null;
  baseUrl: string | null;
  isActive: boolean;
  readyToMigrate: boolean;
  softwareVersion: string | null;
  lastRefreshedAt: string | null;
  secretLast4: string | null;
}

const COLUMNS = `c.id, e.organisation_id, c.entity_id, c.provider, c.state, c.label, c.remote_company_id, c.base_url, c.is_active, c.ready_to_migrate,
  c.software_version, c.last_refreshed_at::text, c.secret_last4`;

/**
 * Every read starts here: an accounting connection, its entity, and the rule "a connection of another organisation is
 * never used": a row whose own organisation differs from its entity's is never read (a seeded row without one takes
 * its entity's).
 */
const FROM = `FROM connection c JOIN entity e ON e.id = c.entity_id
  WHERE c.kind = 'accounting' AND (c.organisation_id IS NULL OR c.organisation_id = e.organisation_id)`;

function rowOf(r: Record<string, unknown>): AccountingConnection {
  return {
    id: String(r.id),
    organisationId: String(r.organisation_id),
    entityId: (r.entity_id as string | null) ?? null,
    kind: "accounting",
    provider: r.provider as AccountingProvider,
    state: String(r.state),
    label: String(r.label),
    remoteCompanyId: (r.remote_company_id as string | null) ?? null,
    baseUrl: (r.base_url as string | null) ?? null,
    isActive: r.is_active === true,
    readyToMigrate: r.ready_to_migrate === true,
    softwareVersion: (r.software_version as string | null) ?? null,
    lastRefreshedAt: (r.last_refreshed_at as string | null) ?? null,
    secretLast4: (r.secret_last4 as string | null) ?? null,
  };
}

/** The accounting connections of these entities of the caller's organisation. */
export async function connectionsOf(db: Db, organisationId: string, entityIds: readonly string[]): Promise<AccountingConnection[]> {
  const r = await db.query(`SELECT ${COLUMNS} ${FROM} AND e.organisation_id = $1 AND c.entity_id = ANY($2::text[]) ORDER BY c.entity_id, c.id`, [organisationId, entityIds]);
  return r.rows.map(rowOf);
}

/** One accounting connection of the caller's organisation and entities, or null (the caller answers not_found). */
export async function connectionIn(db: Db, organisationId: string, entityIds: readonly string[], id: string, lock = false): Promise<AccountingConnection | null> {
  const r = await db.query(`SELECT ${COLUMNS} ${FROM} AND c.id = $1 AND e.organisation_id = $2 AND c.entity_id = ANY($3::text[])${lock ? " FOR UPDATE OF c" : ""}`, [id, organisationId, entityIds]);
  return r.rows[0] ? rowOf(r.rows[0]) : null;
}

/** "An entity books into one software at a time": the one linked, active connection of an entity, or null. */
export async function activeConnectionOf(db: Db, entityId: string): Promise<AccountingConnection | null> {
  const r = await db.query(`SELECT ${COLUMNS} ${FROM} AND c.entity_id = $1 AND c.state = 'linked' AND c.is_active ORDER BY c.id LIMIT 1`, [entityId]);
  return r.rows[0] ? rowOf(r.rows[0]) : null;
}

/** One accounting connection by id, whatever its state (a job reading the connection of a queued run or item). */
export async function connectionById(db: Db, id: string): Promise<AccountingConnection | null> {
  const r = await db.query(`SELECT ${COLUMNS} ${FROM} AND c.id = $1`, [id]);
  return r.rows[0] ? rowOf(r.rows[0]) : null;
}

/** Every linked, active accounting connection of the copy (the jobs work across organisations, one entity at a time). */
export async function liveConnections(db: Db): Promise<AccountingConnection[]> {
  const r = await db.query(`SELECT ${COLUMNS} ${FROM} AND c.state = 'linked' AND c.is_active ORDER BY c.id`);
  return r.rows.map(rowOf);
}

/** The link the port needs, its stored credential opened (TRAMP_SECRET_KEY). Never logged. */
export async function linkOf(db: Db, c: AccountingConnection): Promise<SoftwareLink> {
  const r = await db.query(`SELECT secret_ciphertext FROM connection WHERE id = $1`, [c.id]);
  return { connectionId: c.id, provider: c.provider, remoteCompanyId: c.remoteCompanyId, baseUrl: c.baseUrl, credential: openCredential((r.rows[0]?.secret_ciphertext as string | null) ?? null) };
}

export async function setCompany(db: Db, id: string, remoteCompanyId: string): Promise<void> {
  await db.query(`UPDATE connection SET remote_company_id = $2 WHERE id = $1 AND kind = 'accounting'`, [id, remoteCompanyId]);
}

export async function setRefreshed(db: Db, id: string, at: string): Promise<void> {
  await db.query(`UPDATE connection SET last_refreshed_at = $2 WHERE id = $1 AND kind = 'accounting'`, [id, at]);
}

/** Disconnect: state disconnected, inactive, secret erased; who and when kept; the synced history stays (spec section 6). */
export async function disconnect(db: Db, id: string, by: string, at: string): Promise<void> {
  await db.query(
    `UPDATE connection SET state = 'disconnected', is_active = false, secret_ciphertext = NULL, secret_last4 = NULL, disconnected_by = $2, disconnected_at = $3
      WHERE id = $1 AND kind = 'accounting'`,
    [id, by, at],
  );
}

/** Another entity of the SAME organisation already on this company of this software (pickAccountingCompany conflict). */
export async function companyTakenBy(db: Db, c: AccountingConnection, remoteCompanyId: string): Promise<string | null> {
  const r = await db.query(
    `SELECT c.entity_id ${FROM} AND c.id <> $1 AND c.provider = $2 AND coalesce(c.base_url, '') = coalesce($3, '') AND c.remote_company_id = $4
       AND c.is_active AND c.state = 'linked' AND c.entity_id IS DISTINCT FROM $5 AND e.organisation_id = $6 LIMIT 1`,
    [c.id, c.provider, c.baseUrl, remoteCompanyId, c.entityId, c.organisationId],
  );
  return (r.rows[0]?.entity_id as string | undefined) ?? null;
}
