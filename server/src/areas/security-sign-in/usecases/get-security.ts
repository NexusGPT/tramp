import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { DEFAULT_METHODS } from "../constants.js";
import type { SignInMethod } from "../constants.js";
import type { MethodsByRole } from "../methods.js";
import { readSecuritySetting } from "../stores/settings-store.js";

export interface SecurityView {
  methodsByRole: MethodsByRole;
  defaultMethods: SignInMethod[];
  methodExceptions: string[];
  strictTwoStep: boolean;
  inviteExpiryDays: number | null;
  scimRemovalWaitDays: number | null;
}

/** GET /v1/security/settings (getSecurity, manage_security): the organisation's sign-in rules as saved. */
export async function getSecurity(ctx: UseCaseContext): Promise<SecurityView> {
  const s = await readSecuritySetting(dbOf(ctx), sessionOf(ctx).organisationId);
  return {
    methodsByRole: s.methodsByRole ?? {},
    defaultMethods: [...DEFAULT_METHODS],
    methodExceptions: s.methodExceptions,
    strictTwoStep: s.strictTwoStep,
    inviteExpiryDays: s.inviteExpiryDays,
    scimRemovalWaitDays: s.scimRemovalWaitDays,
  };
}
