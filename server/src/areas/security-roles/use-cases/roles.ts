import type { V2 } from "@tramp/contracts";
import { notFound } from "../../../core/scope.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/context.js";
import { conflictOnDuplicate, openArea, refresh } from "../area.js";
import { areaId } from "../ids.js";
import type { Area } from "../area.js";
import { isKnownAction } from "../domain/actions.js";
import { ADD_ON_BASES } from "../domain/built-in-roles.js";
import { fixedActionProblem, grantProblem } from "../domain/rights.js";
import { bodyOf, optId, optText, text, textList } from "../input.js";
import { deleteRoleRow, getRole as readRole, holdersOf, insertRole, listRoles as readRoles, roleByName, updateRoleRow } from "../stores/roles.js";
import type { RoleRow } from "../stores/roles.js";

type RoleView = V2.Role;

/** The contract's Role record (contracts/src/v2/security-roles.ts). */
export function roleView(r: RoleRow): RoleView {
  return {
    id: r.id, organisationId: r.organisationId, name: r.name, description: r.description, kind: r.kind, builtIn: r.builtIn,
    baseRolesAllowed: r.basesAllowed, actions: r.actions, fixedActions: r.fixedActions, scopable: r.scopable, createdBy: r.createdBy,
  };
}

function knownActions(actions: string[]): string[] {
  const unknown = actions.filter((a) => !isKnownAction(a));
  if (unknown.length > 0) throw new ApiFailure("invalid", `unknown actions: ${unknown.slice(0, 5).join(", ")}`);
  return [...new Set(["read", ...actions])].sort();
}

/** R19: the caller holds every action of what they give (a version 1 finance lead holds all). */
function checkGrant(area: Area, role: Pick<RoleRow, "actions" | "builtIn" | "name">): void {
  const problem = grantProblem(area.assignments.get(area.session.personId) ?? null, { ...role, id: "", kind: "add_on", fixedActions: [], basesAllowed: null });
  if (problem !== null) throw new ApiFailure("not_allowed", problem);
}

async function found(area: Area, roleId: string): Promise<RoleRow> {
  const role = await readRole(area.pool, area.organisationId, roleId);
  if (role === null) throw notFound();
  return role;
}

/** GET /v1/roles: the built-in roles of R4, then the custom roles, each with its actions. */
export async function listRoles(ctx: UseCaseContext): Promise<{ roles: RoleView[] }> {
  const area = await openArea(ctx);
  return { roles: (await readRoles(area.pool, area.organisationId)).map(roleView) };
}

export async function getRole(ctx: UseCaseContext, roleId: string): Promise<RoleView> {
  const area = await openArea(ctx);
  return roleView(await found(area, roleId));
}

/** POST /v1/roles (SEC-37): a custom role, an add-on on employee, accountant or IT admin (R5), from actions or a copy. */
export async function createRole(ctx: UseCaseContext, raw: unknown): Promise<RoleView> {
  const area = await openArea(ctx);
  const b = bodyOf(raw);
  const from = optId(b, "fromRoleId", "rol");
  const copied = typeof from === "string" ? await found(area, from) : null;
  const actions = knownActions(textList(b, "actions") ?? copied?.actions ?? []);
  const name = text(b, "name", { max: 80 });
  if ((await roleByName(area.pool, area.organisationId, name)) !== null) throw new ApiFailure("conflict", `a role named ${name} already exists`);
  const row: RoleRow = {
    id: areaId("rol"), organisationId: area.organisationId, name, description: optText(b, "description", 500) ?? null, kind: "add_on", builtIn: null,
    basesAllowed: [...(ADD_ON_BASES.custom ?? [])], actions, fixedActions: ["read"], scopable: true, createdBy: area.session.personId,
  };
  checkGrant(area, row);
  await insertRole(area.pool, row).catch(conflictOnDuplicate(`a role named ${name}`));
  return roleView(row);
}

/** PATCH /v1/roles/{roleId}: R6, a fixed action stays; owner and admin are never edited. */
export async function updateRole(ctx: UseCaseContext, roleId: string, raw: unknown): Promise<RoleView> {
  const area = await openArea(ctx);
  const role = await found(area, roleId);
  const b = bodyOf(raw);
  const next = textList(b, "actions");
  const actions = next === undefined ? role.actions : knownActions(next);
  const problem = fixedActionProblem(role, actions);
  if (problem !== null) throw new ApiFailure("not_allowed", problem);
  const name = optText(b, "name", 80) ?? role.name;
  const other = await roleByName(area.pool, area.organisationId, name);
  if (other !== null && other.id !== role.id) throw new ApiFailure("conflict", `a role named ${name} already exists`);
  checkGrant(area, { ...role, actions });
  const description = optText(b, "description", 500);
  await updateRoleRow(area.pool, area.organisationId, role.id, { name, description: description === undefined ? role.description : description, actions });
  await refresh(area);
  return roleView({ ...role, name, actions, description: description === undefined ? role.description : description });
}

/** DELETE /v1/roles/{roleId} (SEC-37): a built-in role stays; a held role is refused with the holders' names. */
export async function deleteRole(ctx: UseCaseContext, roleId: string): Promise<{ id: string; deleted: true }> {
  const area = await openArea(ctx);
  const role = await found(area, roleId);
  if (role.builtIn !== null) throw new ApiFailure("not_allowed", `${role.name} is a built-in role and cannot be deleted`);
  const holders = await holdersOf(area.pool, area.organisationId, role.id);
  if (holders.length > 0) {
    throw new ApiFailure("conflict", `${role.name} is held by ${holders.map((h) => h.name).join(", ")}: give them another role first`);
  }
  await deleteRoleRow(area.pool, area.organisationId, role.id);
  await refresh(area);
  return { id: role.id, deleted: true };
}
