import type { Role } from "../organisation-model.js";

/**
 * The DEFAULT rights of version 2 actions `[proposed]`, used only while no role policy is registered
 * (server/src/core/access.ts registerRolePolicy). security-roles.md owns roles: its part (svc-security-roles)
 * registers the policy that reads each person's role and its actions, and that policy then decides.
 * The default is deliberately narrow:
 * - a finance lead may do every action; in lone mode the one approver may too (version 1's rule);
 * - an accountant may do the actions whose word starts with `read` or `export`;
 * - a member may do the self-service actions below, and `read`.
 * Per-record rules (the spender, an eligible approver of the step, never one's own item) stay in the use cases.
 */
export const MEMBER_DEFAULT_ACTIONS: readonly string[] = [
  "read",
  "submit_expense",
  "submit_pay_back",
  "manage_own_payee",
  "request_repayment",
  "edit_trip",
  "request_purchase",
  "comment",
  "capture",
  "code",
  // budgets.md section 6: a member asks for a limit increase, and links an item, on their own limits (svc-budgets)
  "request_limit",
];

export function v2DefaultAllows(role: Role, action: string): boolean {
  if (role === "finance_lead") return true;
  if (role === "accountant") return action.startsWith("read") || action.startsWith("export");
  return MEMBER_DEFAULT_ACTIONS.includes(action);
}
