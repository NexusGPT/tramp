import type { CoreDatabase } from "../../core/database.js";
import { registerScopeResolver } from "../../ports/v2/index.js";
import type { ScopeResolver } from "../../ports/v2/index.js";
import { registerRolesPolicy } from "./policy.js";

/**
 * What this area plugs into the core, once per process (the route file calls it at every build of the app):
 * the role policy (policy.ts), and the scope resolvers of the path parameters {roleId}, {groupId}, {forPersonId}.
 * The core asks a resolver BEFORE the right check, so a record of another organisation answers 404 like a missing one.
 * Each is registered for its id prefix only (rol_, pgp_, per_), so another part's {groupId} of another prefix lives beside
 * it; a (name, prefix) another part registered first is kept and listed in `skipped`.
 */
export const skipped: string[] = [];
let registered = false;

function isDatabase(db: unknown): db is CoreDatabase {
  return typeof db === "object" && db !== null && "pool" in db;
}

function inOrganisation(table: "role" | "people_group" | "person", prefix: string): ScopeResolver {
  const pattern = new RegExp(`^${prefix}_[0-9a-z]{6,40}$`);
  return async ({ id, session, db }) => {
    if (!isDatabase(db) || !pattern.test(id)) return false;
    const status = table === "person" ? ` AND status <> 'removed'` : "";
    const r = await db.pool.query(`SELECT 1 FROM ${table} WHERE organisation_id = $1 AND id = $2${status}`, [session.organisationId, id]);
    return (r.rowCount ?? 0) > 0;
  };
}

function tryRegister(name: string, prefix: string, resolver: ScopeResolver): void {
  try {
    registerScopeResolver(name, resolver, { prefixes: [prefix] });
  } catch (e) {
    skipped.push(name);
    console.warn(`security-roles: {${name}} keeps the resolver registered first (${e instanceof Error ? e.message : String(e)})`);
  }
}

export function registerSecurityRoles(): void {
  if (registered) return;
  registered = true;
  registerRolesPolicy();
  tryRegister("roleId", "rol", inOrganisation("role", "rol"));
  tryRegister("groupId", "pgp", inOrganisation("people_group", "pgp"));
  tryRegister("forPersonId", "per", inOrganisation("person", "per"));
}
