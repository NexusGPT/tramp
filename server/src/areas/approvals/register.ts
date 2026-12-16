import { APPROVER_ROLES } from "@tramp/contracts";
import { registerRolePolicy } from "../../core/access.js";
import { openDatabase, type CoreDatabase } from "../../core/index.js";
import { ApiFailure, type Ports, type ServerEnv } from "../../ports/index.js";
import { registerAreaPort, registerScopeResolver, type ScopeResolver } from "../../ports/v2/index.js";
import { registerBuiltInSubjects } from "./bill/subjects.js";
import { decideFromPort, type PortDecideInput } from "./usecases/port-decide.js";
import { handOver, type HandOverInput } from "./usecases/hand-over.js";
import { bulkApproveFromPort, type PortBulkInput } from "./usecases/port-bulk.js";
import { removalBlockers } from "./usecases/removal.js";
import { stateOfSubject, submitSubject } from "./usecases/submit.js";

/**
 * The seams this part plugs into (server/src/ports/v2 and the core's role policies), registered once per process;
 * the latest route-file load sets the service's env, ports and database (the registrar's; without one, the area's
 * own pool). Registered here:
 * - the `approvals` port: submit, stateOf, decide (AreaPorts) and removalBlockers (rule 7; version 1's removePerson
 *   imports it directly);
 * - scope resolvers of the path ids, each for its own id prefix (a (name, prefix) already taken is skipped and listed
 *   in skippedResolvers);
 * - a role policy letting every approver role reach approve_item and manage_delegation (the per-record rules stay
 *   in the use cases), until svc-security-roles' policy decides roles.
 */
let current: { env: ServerEnv; ports: Ports; db: CoreDatabase | null } | null = null;
let pool: { url: string | undefined; db: CoreDatabase | null } | null = null;
let registered = false;
export const skippedResolvers: string[] = [];

export function areaDatabase(): CoreDatabase {
  if (current === null) throw new ApiFailure("internal", "the approvals area is not loaded");
  if (current.db !== null) return current.db;
  if (pool === null || pool.url !== current.env.TRAMP_DATABASE_URL) {
    void pool?.db?.close();
    pool = { url: current.env.TRAMP_DATABASE_URL, db: openDatabase(current.env, (m, e) => console.error(m, e)) };
  }
  if (pool.db === null) throw new ApiFailure("internal", "this copy of tramp has no database: set TRAMP_DATABASE_URL");
  return pool.db;
}
const clock = () => {
  if (current === null) throw new ApiFailure("internal", "the approvals area is not loaded");
  return current.ports.clock;
};

const isDb = (d: unknown): d is CoreDatabase => typeof d === "object" && d !== null && "pool" in d;
/** A resolver for one table: the row exists in the organisation, and its entity (if any) is in scope or a task names the person. */
function inScope(prefix: string, sql: string): ScopeResolver {
  return async ({ id, session, db }) => {
    if (!id.startsWith(`${prefix}_`) || !isDb(db)) return false;
    const r = await db.pool.query<{ entity_id: string | null; named: boolean }>(sql, [id, session.organisationId, session.personId]);
    const row = r.rows[0];
    return row !== undefined && (row.entity_id === null || session.entityIds.includes(row.entity_id) || row.named);
  };
}
const RESOLVERS: Record<string, ScopeResolver> = {
  flowId: inScope("aflw", `SELECT f.entity_id, EXISTS (SELECT 1 FROM approval_task t WHERE t.flow_id = f.id AND $3 = ANY(t.eligible_ids)) AS named FROM approval_flow f WHERE f.id = $1 AND f.organisation_id = $2`),
  taskId: inScope("atsk", `SELECT f.entity_id, $3 = ANY(t.eligible_ids) AS named FROM approval_task t JOIN approval_flow f ON f.id = t.flow_id WHERE t.id = $1 AND t.organisation_id = $2`),
  policyId: inScope("apol", `SELECT entity_id, false AS named FROM approval_policy WHERE id = $1 AND organisation_id = $2 AND $3::text IS NOT NULL`),
  versionId: inScope("apv", `SELECT p.entity_id, false AS named FROM approval_policy_version v JOIN approval_policy p ON p.id = v.policy_id WHERE v.id = $1 AND v.organisation_id = $2 AND $3::text IS NOT NULL`),
  blockId: inScope("ablk", `SELECT NULL::text AS entity_id, false AS named FROM approval_block WHERE id = $1 AND organisation_id = $2 AND $3::text IS NOT NULL`),
  matrixId: inScope("amtx", `SELECT NULL::text AS entity_id, false AS named FROM approval_matrix WHERE id = $1 AND organisation_id = $2 AND $3::text IS NOT NULL`),
  groupId: inScope("pgp", `SELECT NULL::text AS entity_id, false AS named FROM people_group WHERE id = $1 AND organisation_id = $2 AND $3::text IS NOT NULL`),
  delegationId: inScope("dlg", `SELECT NULL::text AS entity_id, false AS named FROM delegation WHERE id = $1 AND organisation_id = $2 AND $3::text IS NOT NULL`),
};
const APPROVER_ACTIONS = new Set(["approve_item", "manage_delegation"]);

/** The id prefix each resolver answers for (the core keys resolvers on the path name and the prefix). */
const PREFIXES: Record<string, string> = { flowId: "aflw", taskId: "atsk", policyId: "apol", versionId: "apv", blockId: "ablk", matrixId: "amtx", groupId: "pgp", delegationId: "dlg" };

export function registerApprovalsArea(deps: { env: ServerEnv; ports: Ports; db: CoreDatabase | null }): void {
  current = deps;
  if (registered) return;
  registered = true;
  registerBuiltInSubjects();
  for (const [name, resolver] of Object.entries(RESOLVERS)) {
    try {
      registerScopeResolver(name, resolver, { prefixes: [PREFIXES[name]!] });
    } catch {
      skippedResolvers.push(name);
    }
  }
  registerRolePolicy({
    name: "approvals.approver-actions",
    decide: ({ session, action }) => (APPROVER_ACTIONS.has(action) && APPROVER_ROLES[session.access.role] ? "allow" : "abstain"),
  });
  const port = {
    submit: (input: Parameters<typeof submitSubject>[2]) => submitSubject(areaDatabase(), clock(), input),
    stateOf: (input: { subjectType: string; subjectId: string }) => stateOfSubject(areaDatabase().pool, input),
    decide: (input: PortDecideInput) => decideFromPort(areaDatabase(), clock(), input),
    removalBlockers: (input: { organisationId: string; personId: string }) => removalBlockers(areaDatabase().pool, input),
    handOver: (input: HandOverInput) => handOver(input),
    bulkApprove: (input: PortBulkInput) => bulkApproveFromPort(areaDatabase(), clock(), input),
  };
  registerAreaPort("approvals", port);
}
