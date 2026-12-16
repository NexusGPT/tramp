import { notFound } from "../../../core/scope.js";
import type { UseCaseContext } from "../../../ports/context.js";
import { ApiFailure } from "../../../ports/http.js";
import { openArea } from "../area.js";
import type { Area } from "../area.js";
import { actionsOf } from "../domain/rights.js";
import { externalLabel } from "../domain/people-rules.js";
import { readPeople, readPerson } from "../stores/people.js";
import type { PersonRow } from "../stores/people.js";
import { listRoles } from "../stores/roles.js";

/** A person as People shows them (security-roles.md section 6 getPerson): role, add-ons, scope, manager, state, label. */
export interface PersonView {
  id: string;
  name: string;
  email: string;
  state: string;
  baseRole: { id: string; name: string; builtIn: string | null } | null;
  addOns: Array<{ roleId: string; name: string; entityIds: string[] | null }>;
  /** null = every entity of the organisation (R7). */
  entityIds: string[] | null;
  reportsTo: string | null;
  externalFirm: string | null;
  /** SEC-33: "external · <firm>" for a person of an outside firm, else null. */
  label: string | null;
  departmentId: string | null;
  locationId: string | null;
  endsOn: string | null;
  /** A scheduled invite's send date (sendInvite `schedule`), else null. */
  inviteScheduledOn: string | null;
  owner: boolean;
  /** R3: every action the person holds, or null while they hold version 1's role only. */
  actions: string[] | null;
  v1Role: string;
}

export async function viewsOf(area: Area, people: PersonRow[]): Promise<PersonView[]> {
  const roles = new Map((await listRoles(area.pool, area.organisationId)).map((r) => [r.id, r]));
  return people.map((p) => {
    const base = p.baseRoleId === null ? undefined : roles.get(p.baseRoleId);
    const assignment = area.assignments.get(p.id);
    return {
      id: p.id, name: p.name, email: p.email, state: p.status,
      baseRole: base === undefined ? null : { id: base.id, name: base.name, builtIn: base.builtIn },
      addOns: p.addOns.map((a) => ({ roleId: a.roleId, name: roles.get(a.roleId)?.name ?? a.roleId, entityIds: a.entityIds })),
      entityIds: p.wholeOrganisation ? null : p.entityIds,
      reportsTo: p.reportsTo, externalFirm: p.externalFirm, label: externalLabel(p.externalFirm),
      departmentId: p.departmentId, locationId: p.locationId, endsOn: p.endsOn, inviteScheduledOn: p.inviteScheduledOn, owner: p.owner,
      actions: assignment === undefined ? null : [...actionsOf(assignment)].sort(), v1Role: p.v1Role,
    };
  });
}

export async function personViewOf(area: Area, personId: string): Promise<PersonView> {
  const p = await readPerson(area.pool, area.organisationId, personId);
  if (p === null) throw notFound();
  const [view] = await viewsOf(area, [p]);
  if (view === undefined) throw notFound();
  return view;
}

/** GET /v1/people/{personId}: the core has checked the person is of the caller's organisation (INPUT_ID_RULES). */
export async function getPerson(ctx: UseCaseContext, personId: string): Promise<PersonView> {
  return personViewOf(await openArea(ctx), personId);
}

/** GET /v1/entities/{entityId}/people (SEC-33): the people who see this entity, each with their label. */
export async function listEntityPeople(ctx: UseCaseContext, entityId: string): Promise<{ people: PersonView[] }> {
  const area = await openArea(ctx);
  const people = (await readPeople(area.pool, area.organisationId, null)).filter((p) => p.status !== "removed" && (p.wholeOrganisation || p.entityIds.includes(entityId)));
  return { people: await viewsOf(area, people) };
}

/** POST /v1/people/{personId}/preview (R11): what that person sees and may do; the caller's own rights never widen. */
export async function previewPerson(ctx: UseCaseContext, personId: string): Promise<{ person: PersonView; readOnly: true }> {
  const area = await openArea(ctx);
  const person = await personViewOf(area, personId);
  // R15, H7: a preview never targets an admin or the owner.
  if (person.owner || person.baseRole?.builtIn === "owner" || person.baseRole?.builtIn === "admin") throw new ApiFailure("not_allowed", "a preview never targets an admin or the owner");
  return { person, readOnly: true };
}

/** GET /v1/me/security: the caller's own roles, scope and state. */
export async function getMySecurity(ctx: UseCaseContext): Promise<{ person: PersonView; loneMode: boolean }> {
  const area = await openArea(ctx);
  return { person: await personViewOf(area, area.session.personId), loneMode: area.session.loneMode };
}
