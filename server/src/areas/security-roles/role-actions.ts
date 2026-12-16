import type pg from "pg";
import { ApiFailure } from "../../ports/http.js";
import { isKnownAction } from "./domain/actions.js";
import { ensureBuiltInRoles, getRole, listRoles, updateRoleRow } from "./stores/roles.js";

/**
 * The function pair other parts use to read and switch ONE action of a role (developer-platform.md 5.12: AI access per
 * role is a view over role.actions; svc-developer's GET/PUT /v1/developer/ai-access). Every query is filtered on the
 * organisation. A fixed action (R6: `read` everywhere, every action of owner and admin) is never switched: not_allowed.
 * The role policy reads role.actions from the database at every call, so the next call is decided on the new set.
 */
export interface RoleActions {
  roleId: string;
  name: string;
  builtIn: string | null;
  actions: string[];
  fixedActions: string[];
}

/** Every role of the organisation with its actions (the built-in roles of R4 are written first when missing). */
export async function getRoleActions(pool: pg.Pool, organisationId: string): Promise<RoleActions[]> {
  await ensureBuiltInRoles(pool, organisationId);
  return (await listRoles(pool, organisationId)).map((r) => ({ roleId: r.id, name: r.name, builtIn: r.builtIn, actions: r.actions, fixedActions: r.fixedActions }));
}

/** Switches `action` on or off for one role of the organisation; answers the role's actions after the switch. */
export async function setRoleAction(pool: pg.Pool, organisationId: string, input: { roleId: string; action: string; on: boolean }): Promise<RoleActions> {
  if (!isKnownAction(input.action)) throw new ApiFailure("invalid", `unknown action ${input.action}`);
  const role = await getRole(pool, organisationId, input.roleId);
  if (role === null) throw new ApiFailure("not_found", "no such record");
  if (role.fixedActions.includes(input.action) || role.builtIn === "owner" || role.builtIn === "admin") {
    throw new ApiFailure("not_allowed", `${input.action} is fixed for ${role.name} and cannot be switched`);
  }
  const actions = input.on ? [...new Set([...role.actions, input.action])].sort() : role.actions.filter((a) => a !== input.action);
  await updateRoleRow(pool, organisationId, role.id, { name: role.name, description: role.description, actions });
  return { roleId: role.id, name: role.name, builtIn: role.builtIn, actions, fixedActions: role.fixedActions };
}
