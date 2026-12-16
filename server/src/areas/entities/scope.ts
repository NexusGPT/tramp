import type { CoreDatabase } from "../../core/index.js";
import { registerScopeResolver } from "../../ports/v2/index.js";
import type { ScopeResolver } from "../../ports/v2/index.js";

/**
 * The scope resolvers of this part's path ids (server/src/ports/v2 seam 2), each registered for its own id prefix
 * (the registry keys on the path name AND the prefix: {importId} is also v2-invoices'). The core asks them BEFORE the
 * right check, so a record of another organisation, or of an entity outside the caller's scope, answers 404 like a
 * missing one.
 * - {importId} eim_: an entity import is the organisation's (it creates entities, so it has none yet);
 * - {identityId} sid_: a supplier identity is the organisation's, like its supplier;
 * - {vatCheckId} vck_: the organisation's AND its entity in the caller's scope.
 */
const isDatabase = (db: unknown): db is CoreDatabase => typeof db === "object" && db !== null && "pool" in db;

const orgRecord = (table: string, prefix: string): ScopeResolver => async ({ id, session, db }) => {
  if (!isDatabase(db) || !new RegExp(`^${prefix}_[0-9a-z]{6,40}$`).test(id)) return false;
  const r = await db.pool.query(`SELECT 1 FROM ${table} WHERE id = $1 AND organisation_id = $2`, [id, session.organisationId]);
  return r.rowCount === 1;
};

const vatCheckInScope: ScopeResolver = async ({ id, session, db }) => {
  if (!isDatabase(db) || !/^vck_[0-9a-z]{6,40}$/.test(id)) return false;
  const r = await db.pool.query(`SELECT 1 FROM vat_check WHERE id = $1 AND organisation_id = $2 AND entity_id = ANY($3::text[])`, [id, session.organisationId, session.entityIds]);
  return r.rowCount === 1;
};

export function registerEntityScopes(): void {
  registerScopeResolver("importId", orgRecord("entity_import", "eim"), { prefixes: ["eim"] });
  registerScopeResolver("identityId", orgRecord("supplier_identity", "sid"), { prefixes: ["sid"] });
  registerScopeResolver("vatCheckId", vatCheckInScope, { prefixes: ["vck"] });
}
