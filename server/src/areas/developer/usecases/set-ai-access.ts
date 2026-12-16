import type { z } from "zod";
import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { rolesOf, setRoleActions } from "../adapters/role-actions-store.js";
import { AI_ACTIONS, accessOf, withAccess } from "../domain/ai-access.js";
import type { SetAiAccessBody } from "../domain/ai-access.js";
import { getAiAccess } from "./get-ai-access.js";

/**
 * PUT /v1/developer/ai-access (setAiAccess, DEV-33): sets each named role's level by rewriting its two AI actions in
 * `role.actions`. A role whose `fixed_actions` holds one of them cannot change it (`invalid`); an unknown role is
 * `not_found`. All roles or none, in one transaction.
 */
export async function setAiAccess(ctx: UseCaseContext, body: z.infer<typeof SetAiAccessBody>) {
  const session = sessionOf(ctx);
  await withTransaction(dbOf(ctx), async (client) => {
    const roles = new Map((await rolesOf(client, session.organisationId, true)).map((r) => [r.id, r]));
    const problems: Array<{ path: string; problem: string }> = [];
    body.roles.forEach((wanted, i) => {
      const role = roles.get(wanted.roleId);
      if (role === undefined) throw new ApiFailure("not_found", "not found");
      const fixed = role.fixedActions.some((a) => (AI_ACTIONS as readonly string[]).includes(a));
      if (fixed && accessOf(role.actions) !== wanted.access) problems.push({ path: `/roles/${i}/access`, problem: `the role ${role.name} has fixed AI actions` });
    });
    if (problems.length > 0) throw new ApiFailure("invalid", "a fixed role cannot change", { fields: problems });
    for (const wanted of body.roles) {
      const role = roles.get(wanted.roleId);
      if (role !== undefined) await setRoleActions(client, session.organisationId, role.id, withAccess(role.actions, wanted.access));
    }
  });
  return getAiAccess(ctx);
}
