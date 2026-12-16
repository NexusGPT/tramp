import { appendEvent, dbOf, sessionOf } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { checkMethodsByRole } from "../methods.js";
import { readSecuritySetting, saveSecuritySetting } from "../stores/settings-store.js";
import { getSecurity } from "./get-security.js";
import type { SecurityView } from "./get-security.js";

const PER_ID = /^per_[0-9a-z]{6,40}$/;

/**
 * PUT /v1/security/settings (updateSecurity, SEC-03 and SEC-18, manage_security). A change that leaves a role with
 * no method is refused WHOLE with "each role keeps one way in" and nothing is saved (rule R10). Fields left out
 * keep their saved value. The answer carries the organisation id, so the core files one event row for the write.
 */
export async function updateSecurity(ctx: UseCaseContext, body: { methodsByRole?: unknown; methodExceptions?: unknown; strictTwoStep?: unknown }): Promise<SecurityView & { id: string }> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const saved = await readSecuritySetting(db, session.organisationId);
  let methodsByRole = saved.methodsByRole ?? {};
  if (body.methodsByRole !== undefined) {
    const checked = checkMethodsByRole(body.methodsByRole);
    if (!checked.ok) throw new ApiFailure("invalid", checked.problems.some((p) => p.problem === "each role keeps one way in") ? "each role keeps one way in" : "the sign-in methods are not valid", { fields: checked.problems });
    methodsByRole = { ...methodsByRole, ...checked.value };
  }
  let methodExceptions = saved.methodExceptions;
  if (body.methodExceptions !== undefined) {
    if (!Array.isArray(body.methodExceptions) || !body.methodExceptions.every((p) => typeof p === "string" && PER_ID.test(p))) {
      throw new ApiFailure("invalid", "methodExceptions is a list of person ids", { fields: [{ path: "/methodExceptions", problem: "a list of per_ ids" }] });
    }
    methodExceptions = [...new Set(body.methodExceptions as string[])];
  }
  if (body.strictTwoStep !== undefined && typeof body.strictTwoStep !== "boolean") {
    throw new ApiFailure("invalid", "strictTwoStep is true or false", { fields: [{ path: "/strictTwoStep", problem: "a boolean" }] });
  }
  const strictTwoStep = typeof body.strictTwoStep === "boolean" ? body.strictTwoStep : saved.strictTwoStep;
  await saveSecuritySetting(db, session.organisationId, { methodsByRole, methodExceptions, strictTwoStep });
  if (body.methodsByRole !== undefined) {
    await appendEvent(db, { organisationId: session.organisationId, personId: session.personId, action: "security.methods_changed", recordId: session.organisationId, at: ctx.ports.clock.now() });
  }
  return { id: session.organisationId, ...(await getSecurity(ctx)) };
}
