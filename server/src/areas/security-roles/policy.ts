import type pg from "pg";
import { callRightsOf, registerRightsLoader, registerRolePolicy } from "../../core/access.js";
import type { RightDecision } from "../../core/access.js";
import { decideAction, entitiesOfAction } from "./domain/rights.js";
import type { Assignment, RoleFacts } from "./domain/rights.js";
import { isMissingStore, refuseIfRolesWereLost } from "./store-state.js";

/**
 * The role policy of security-roles.md R3 (server/src/core/access.ts registerRolePolicy), order -10: before the area
 * defaults (order 10, e.g. reports' member rule), so a version 2 role decides first. It decides for every person who
 * holds a version 2 base role; a person with version 1's role only is passed on ("abstain") and version 1 stands.
 *
 * NO cache: the person's roles are read from the database at EVERY call, by the rights loader the core runs in
 * loadSession, and kept only on that call's session. A restart, a second server, or a change written by another
 * process is seen at the next call.
 */
export const POLICY_ORDER = -10;
const LOADER = "security-roles";

interface RoleRaw { id: string; name: string; kind: "base" | "add_on"; built_in: string | null; actions: string[]; fixed_actions: string[] | null; base_roles_allowed: string[] | null }
const factsOf = (r: RoleRaw): RoleFacts => ({ id: r.id, name: r.name, kind: r.kind, builtIn: r.built_in, actions: r.actions, fixedActions: r.fixed_actions ?? [], basesAllowed: r.base_roles_allowed });
const ROLE_COLS = `r.id, r.name, r.kind, r.built_in, r.actions, r.fixed_actions, r.base_roles_allowed`;

/**
 * Every assignment of one organisation (or of the people named), read now. Used per call: by the loader for the
 * caller, and by this area's use cases for the people they show or check (R19).
 */
export async function readAssignments(db: pg.Pool, organisationId: string, personIds: string[] | null = null): Promise<Map<string, Assignment>> {
  const q = (sql: string) => db.query(sql, [organisationId, personIds]);
  const [bases, addOns, groups] = await Promise.all([
    q(`SELECT p.id AS person_id, p.owner, ${ROLE_COLS} FROM person p JOIN role r ON r.id = p.base_role_id AND r.organisation_id = p.organisation_id
       WHERE p.organisation_id = $1 AND p.status <> 'removed' AND ($2::text[] IS NULL OR p.id = ANY($2::text[]))`),
    q(`SELECT pr.person_id, pr.entity_ids, ${ROLE_COLS} FROM person_role pr JOIN role r ON r.id = pr.role_id AND r.organisation_id = pr.organisation_id
       WHERE pr.organisation_id = $1 AND ($2::text[] IS NULL OR pr.person_id = ANY($2::text[]))`),
    q(`SELECT gp.person_id, ${ROLE_COLS} FROM group_person gp JOIN group_role gr ON gr.group_id = gp.group_id AND gr.organisation_id = gp.organisation_id
       JOIN role r ON r.id = gr.role_id AND r.organisation_id = gr.organisation_id WHERE gp.organisation_id = $1 AND ($2::text[] IS NULL OR gp.person_id = ANY($2::text[]))`),
  ]);
  const out = new Map<string, Assignment>();
  for (const row of bases.rows as Array<RoleRaw & { person_id: string; owner: boolean }>) {
    out.set(row.person_id, { personId: row.person_id, owner: row.owner, base: factsOf(row), addOns: [], groupRoles: [] });
  }
  for (const row of addOns.rows as Array<RoleRaw & { person_id: string; entity_ids: string[] | null }>) out.get(row.person_id)?.addOns.push({ role: factsOf(row), entityIds: row.entity_ids });
  for (const row of groups.rows as Array<RoleRaw & { person_id: string }>) out.get(row.person_id)?.groupRoles.push(factsOf(row));
  return out;
}

/** What the loader reads for the caller at each call: their version 2 roles, and how many people report to them. */
interface CallRights { assignment: Assignment | null; reports: number }
function isCallRights(x: unknown): x is CallRights {
  return typeof x === "object" && x !== null && "assignment" in x && "reports" in x;
}

/** The team action of svc-mobile-home (GET /v1/team/spending): a person with people reporting to them holds it. */
export const TEAM_ACTION = "read_team";

async function loadCallRights(db: pg.Pool, organisationId: string, personId: string): Promise<CallRights> {
  try {
    const [assignments, reports] = await Promise.all([
      readAssignments(db, organisationId, [personId]),
      db.query<{ n: string }>(`SELECT count(*) AS n FROM person WHERE organisation_id = $1 AND reports_to = $2 AND status <> 'removed'`, [organisationId, personId]),
    ]);
    return { assignment: assignments.get(personId) ?? null, reports: Number(reports.rows[0]?.n ?? 0) };
  } catch (e) {
    // Read at THIS call, never remembered. Only a missing table or column on a database that never had roles means
    // "no version 2 role"; a database that lost them fails closed; any other error fails the call as it is.
    if (!isMissingStore(e)) throw e;
    await refuseIfRolesWereLost(db, e);
    return { assignment: null, reports: 0 };
  }
}

let registered = false;

/** Registers the loader and the policy once per process (the route file calls it at every build of the app). */
export function registerRolesPolicy(): void {
  if (registered) return;
  registered = true;
  registerRightsLoader({
    name: LOADER,
    load: async (db, session) => loadCallRights(db.pool, session.organisationId, session.personId),
  });
  registerRolePolicy({
    name: "security-roles",
    order: POLICY_ORDER,
    decide: ({ session, action }): RightDecision => {
      const r = callRightsOf(session, LOADER);
      if (!isCallRights(r)) return "abstain";
      // A person with people reporting to them reads their team (which people: the use case reads teamOf).
      if (action === TEAM_ACTION && r.reports > 0) return "allow";
      return r.assignment === null ? "abstain" : decideAction(r.assignment, action);
    },
    // the companies of an allowed action (the cash read's probe P3): null (the whole invite) unless only add-ons limited to companies grant it
    entitiesFor: ({ session, action }) => {
      const r = callRightsOf(session, LOADER);
      return isCallRights(r) && r.assignment !== null ? entitiesOfAction(r.assignment, action) : null;
    },
  });
}
