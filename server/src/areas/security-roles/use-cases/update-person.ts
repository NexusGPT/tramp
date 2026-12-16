import { notFound } from "../../../core/scope.js";
import type { UseCaseContext } from "../../../ports/context.js";
import { ApiFailure } from "../../../ports/http.js";
import { openArea, refresh, tx } from "../area.js";
import type { Area } from "../area.js";
import { PERSON_STATES, loopProblem, moveProblem } from "../domain/people-rules.js";
import type { PersonState } from "../domain/people-rules.js";
import { combinationProblem, grantProblem } from "../domain/rights.js";
import type { RoleFacts } from "../domain/rights.js";
import { bodyOf, idList, oneOf, optId, optText } from "../input.js";
import type { Body } from "../input.js";
import { readPeople, replaceAddOns, writePersonColumns } from "../stores/people.js";
import { endSessionsOf } from "../stores/sessions.js";
import { requireOwned } from "../owned.js";
import type { PersonRow } from "../stores/people.js";
import { getRole } from "../stores/roles.js";
import type { RoleRow } from "../stores/roles.js";
import { personViewOf } from "./people-view.js";
import type { PersonView } from "./people-view.js";

async function roleOf(area: Area, id: string): Promise<RoleRow> {
  const role = await getRole(area.pool, area.organisationId, id);
  if (role === null) throw notFound();
  const problem = grantProblem(area.assignments.get(area.session.personId) ?? null, role);
  if (problem !== null) throw new ApiFailure("not_allowed", problem);
  return role;
}

function addOnsOf(b: Body): Array<{ roleId: string; entityIds: string[] | null }> | undefined {
  const raw = b.addOns;
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw) || raw.length > 20) throw new ApiFailure("invalid", "addOns must be a list of { roleId, entityIds }");
  return raw.map((x) => {
    const item = bodyOf(x);
    const roleId = optId(item, "roleId", "rol");
    if (typeof roleId !== "string") throw new ApiFailure("invalid", "each add-on needs a roleId");
    return { roleId, entityIds: idList(item, "entityIds", "ent") ?? null };
  });
}

/** R8 and R13: the state move and the manager link, checked against the whole organisation. */
function checkMoves(area: Area, people: PersonRow[], person: PersonRow, state: PersonState | undefined, reportsTo: string | null | undefined): void {
  if (state !== undefined) {
    const from = (PERSON_STATES as readonly string[]).includes(person.status) ? (person.status as PersonState) : "active";
    const problem = moveProblem({ from, to: state, self: person.id === area.session.personId, owner: person.owner });
    if (problem !== null) throw new ApiFailure("not_allowed", problem);
  }
  if (reportsTo !== undefined && reportsTo !== null) {
    const problem = loopProblem(person.id, reportsTo, new Map(people.map((p) => [p.id, p.reportsTo])));
    if (problem !== null) throw new ApiFailure("invalid", problem);
  }
}

/** PATCH /v1/people/{personId}: role, add-ons (R5, R19), manager (R13), state (R8), firm, department, location, end date. */
export async function updatePerson(ctx: UseCaseContext, personId: string, raw: unknown): Promise<PersonView> {
  const area = await openArea(ctx);
  const b = bodyOf(raw);
  const state = oneOf(b, "state", PERSON_STATES);
  const baseRoleId = optId(b, "baseRoleId", "rol");
  const addOns = addOnsOf(b);
  const columns: Record<string, unknown> = {};
  const put = (col: string, v: unknown): void => {
    if (v !== undefined) columns[col] = v;
  };
  put("reports_to", optId(b, "reportsTo", "per"));
  put("external_firm", optText(b, "externalFirm", 120));
  put("department_id", optId(b, "departmentId", "dep"));
  put("location_id", optId(b, "locationId", "loc"));
  const endsOn = optText(b, "endsOn", 10);
  if (typeof endsOn === "string" && !/^\d{4}-\d{2}-\d{2}$/.test(endsOn)) throw new ApiFailure("invalid", "endsOn is a date like 2027-06-30");
  put("ends_on", endsOn);
  // R19, H6: every role change runs the grant check. Clearing the base role would hand the person version 1's rights
  // with no check, so a person always keeps a base role once given one.
  if (baseRoleId === null) throw new ApiFailure("invalid", "a person keeps a base role: give another base role");
  if (baseRoleId !== undefined) columns.base_role_id = baseRoleId;
  await requireOwned(area.pool, area.organisationId, "person", [columns.reports_to as string | null | undefined]);
  await requireOwned(area.pool, area.organisationId, "department", [columns.department_id as string | null | undefined]);
  await requireOwned(area.pool, area.organisationId, "location", [columns.location_id as string | null | undefined]);
  const people = await readPeople(area.pool, area.organisationId, null);
  const person = people.find((p) => p.id === personId);
  if (person === undefined) throw notFound();
  checkMoves(area, people, person, state, columns.reports_to as string | null | undefined);
  const base = typeof baseRoleId === "string" ? await roleOf(area, baseRoleId) : null;
  if (base !== null && base.kind !== "base") throw new ApiFailure("invalid", `${base.name} is an add-on, not a base role`);
  // R5 reads the base the person holds; one with version 1's role only counts as that role (member, finance_lead, accountant).
  const stored = person.baseRoleId === null ? null : await getRole(area.pool, area.organisationId, person.baseRoleId);
  const baseNow: RoleFacts = base ?? stored ?? { id: "", name: person.v1Role, kind: "base", builtIn: person.v1Role, actions: [], fixedActions: [], basesAllowed: null };
  for (const a of addOns ?? []) {
    const role = await roleOf(area, a.roleId);
    const problem = combinationProblem(baseNow, role);
    if (problem !== null) throw new ApiFailure("invalid", problem);
    if (a.entityIds !== null && (!role.scopable || a.entityIds.length === 0)) throw new ApiFailure("invalid", `${role.name} cannot be limited to entities (R7)`);
  }
  await tx(area, async (client) => {
    if (typeof optText(b, "name", 120) === "string") await client.query(`UPDATE person SET name = $3 WHERE organisation_id = $1 AND id = $2`, [area.organisationId, personId, optText(b, "name", 120)]);
    await writePersonColumns(client, area.organisationId, personId, columns);
    if (state !== undefined) await client.query(`UPDATE person SET status = $3 WHERE organisation_id = $1 AND id = $2`, [area.organisationId, personId, state]);
    if (state === "inactive" || state === "removed") await endSessionsOf(client, area.organisationId, [personId]);
    if (addOns !== undefined) await replaceAddOns(client, area.organisationId, personId, addOns);
  });
  await refresh(area);
  return personViewOf(area, personId);
}
