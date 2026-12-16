/**
 * What other parts import from People and roles (docs/lanes/svc-security-roles.md):
 * - getRoleActions / setRoleAction: AI access per role as a view over role.actions (developer-platform.md 5.12,
 *   svc-developer's GET/PUT /v1/developer/ai-access); a fixed action, owner and admin answer not_allowed;
 * - managesPerson: is one person in another's manager line (reports_to, SEC-34), for expenses, approvals, reports;
 * - teamOf + TEAM_ACTION: the people in a manager's line, for svc-mobile-home's team spending (read_team).
 */
export { getRoleActions, setRoleAction } from "./role-actions.js";
export type { RoleActions } from "./role-actions.js";
export { managesPerson, teamOf } from "./stores/people.js";
export { TEAM_ACTION } from "./policy.js";
