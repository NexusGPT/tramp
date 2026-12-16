import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { rolesOf } from "../adapters/role-actions-store.js";
import { accessOf } from "../domain/ai-access.js";
import type { AiAccess } from "../domain/ai-access.js";

/** GET /v1/developer/ai-access (getAiAccess, DEV-33): each role of the organisation and who in it may connect AI tools. */
export async function getAiAccess(ctx: UseCaseContext): Promise<{ roles: Array<{ roleId: string; name: string; access: AiAccess; fixed: boolean }> }> {
  const roles = await rolesOf(dbOf(ctx).pool, sessionOf(ctx).organisationId);
  return { roles: roles.map((r) => ({ roleId: r.id, name: r.name, access: accessOf(r.actions), fixed: r.fixedActions.some((a) => a === "connect_ai_tool" || a === "manage_ai_tools") })) };
}
