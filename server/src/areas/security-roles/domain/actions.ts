import { Action, V2 } from "@tramp/contracts";

/**
 * AI access per role (developer-platform.md 5.12, ruling in master edb1fff): a view over role.actions. Neither action
 * is in this copy's route table yet (svc-developer's GET/PUT /v1/developer/ai-access reads them through role-actions.ts).
 */
export const AI_ACCESS_ACTIONS = ["connect_ai_tool", "manage_ai_tools"] as const;

/**
 * Every action a role can hold: version 1's actions (contracts/src/organisation-model.ts) and the action of every
 * version 2 route (contracts/src/v2/route-table.ts). Computed from the contract, never typed here, so a new route's
 * action joins at once (security-roles.md R3 and R4).
 */
export const ALL_ACTIONS: readonly string[] = [
  ...new Set<string>([...Action.options, ...V2.V2_ROUTES.map((r) => r.action).filter((a): a is string => typeof a === "string"), ...AI_ACCESS_ACTIONS]),
].sort();

/** A read action: `read`, `read_*`, `export*` and `list*` words never change a record (R4 view-only admin). */
export function isReadAction(action: string): boolean {
  return action === "read" || action.startsWith("read_") || action.startsWith("export");
}

export function isKnownAction(action: string): boolean {
  return ALL_ACTIONS.includes(action);
}

/** The actions of one area's routes (the area file named in the route table), for the roles of R4 built from areas. */
export function actionsOfArea(area: string): string[] {
  return [...new Set(V2.V2_ROUTES.filter((r) => r.area === area && typeof r.action === "string").map((r) => r.action as string))];
}
