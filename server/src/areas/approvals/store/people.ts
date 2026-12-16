import { APPROVER_ROLES, entitiesInScope } from "@tramp/contracts";
import type { Access, PersonStatus } from "@tramp/contracts";
import { accessOf } from "../../../core/index.js";
import type { Q } from "../domain/subjects.js";

/** The people of an organisation as the engine reads them: status, role, scope (version 1's person and person_entity). */
export interface OrgPerson {
  id: string;
  organisationId: string;
  name: string;
  status: PersonStatus;
  access: Access;
  jobTitle: string | null;
}

export async function peopleOf(db: Q, organisationId: string): Promise<OrgPerson[]> {
  const r = await db.query<{ id: string; name: string; status: PersonStatus; role: Access["role"]; whole_organisation: boolean; job_title: string | null; entity_ids: string[] }>(
    `SELECT p.id, p.name, p.status, p.role, p.whole_organisation, p.job_title,
       coalesce(array_agg(pe.entity_id ORDER BY pe.entity_id) FILTER (WHERE pe.entity_id IS NOT NULL), '{}') AS entity_ids
     FROM person p LEFT JOIN person_entity pe ON pe.person_id = p.id WHERE p.organisation_id = $1 GROUP BY p.id ORDER BY p.id`,
    [organisationId],
  );
  return r.rows.map((p) => ({ id: p.id, organisationId, name: p.name, status: p.status, access: accessOf(p, p.entity_ids), jobTitle: p.job_title }));
}

/** Active, a role that approves (members and finance leads, not an accountant), and the entity in their scope. */
export function mayApproveIn(p: OrgPerson, organisationId: string, entityId: string): boolean {
  if (p.status !== "active" || !APPROVER_ROLES[p.access.role]) return false;
  return entitiesInScope(p, [{ id: entityId, organisationId }]).length === 1;
}

/** Rule 4: exactly one active person who may approve. Computed at each call, never stored. */
export function isLone(people: readonly OrgPerson[]): boolean {
  return people.filter((p) => p.status === "active" && APPROVER_ROLES[p.access.role]).length === 1;
}

/** Everyone who acts for this person (security-roles.md acts_for): removed from the person's own items (rule 1). */
export async function assistantsOf(db: Q, organisationId: string, personId: string): Promise<string[]> {
  const r = await db.query<{ assistant_id: string }>(`SELECT assistant_id FROM acts_for WHERE organisation_id = $1 AND for_person_id = $2`, [organisationId, personId]);
  return r.rows.map((x) => x.assistant_id);
}

/** The delegates acting for each of these people today (rule 13: an active delegation, inside its dates). */
export async function delegatesToday(db: Q, organisationId: string, personIds: readonly string[], today: string): Promise<Map<string, string[]>> {
  const r = await db.query<{ person_id: string; delegate_id: string }>(
    `SELECT person_id, delegate_id FROM delegation WHERE organisation_id = $1 AND person_id = ANY($2::text[]) AND state IN ('active', 'scheduled')
       AND starts_on <= $3::date AND (ends_on IS NULL OR ends_on >= $3::date)`,
    [organisationId, personIds, today],
  );
  const out = new Map<string, string[]>();
  for (const x of r.rows) out.set(x.person_id, [...(out.get(x.person_id) ?? []), x.delegate_id]);
  return out;
}
