import { ApiFailure } from "../../../ports/http.js";
import type { Area } from "../area.js";
import { builtIn } from "../domain/built-in-roles.js";
import { grantProblem } from "../domain/rights.js";
import type { RoleFacts } from "../domain/rights.js";

/**
 * A person given NO base role holds version 1's member rights (approve_bill among them), so that grant is checked as
 * the built-in Member role's actions, which hold version 1's member rights and the area defaults.
 */
function versionOneMember(): RoleFacts {
  return { id: "", name: "Member (no base role)", kind: "base", builtIn: "member", actions: builtIn("member")?.actions ?? [], fixedActions: [], basesAllowed: null };
}

/** R19: the caller gives `role` (null = no base role) only when they hold every action in it; only owner or admin gives admin. */
export function requireGrant(area: Area, role: RoleFacts | null): void {
  const problem = grantProblem(area.assignments.get(area.session.personId) ?? null, role ?? versionOneMember());
  if (problem !== null) throw new ApiFailure("not_allowed", problem);
}

/** R19: a caller limited to some entities never gives every entity (null, or an empty list, means every entity). */
export function requireScopeGrant(area: Area, entityIds: readonly string[] | null): void {
  if ((entityIds === null || entityIds.length === 0) && area.session.access.scope.kind !== "organisation") {
    throw new ApiFailure("not_allowed", "you do not see every entity yourself");
  }
}
