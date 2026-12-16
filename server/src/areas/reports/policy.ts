import type { RolePolicy } from "../../core/access.js";

/**
 * The default rights of this area's actions (docs/spec/dashboards.md section 7 "Who sees what", `[proposed]`):
 * finance lead and admin: every action (the core's default already allows a finance lead); member:
 * `read_reports`, `manage_reports`, `export_table`; accountant: `read_reports`, `manage_reports` (own dashboards),
 * `export_table`. The core's narrow version 2 default (contracts/src/v2/rights.ts) refuses a member these three, so
 * this policy says "allow" for them and ABSTAINS on everything else, leaving every other action to the default.
 * The core orders policies (`order`): custom roles first, this area default after them.
 */
const MEMBER_ALLOWS: ReadonlySet<string> = new Set(["read_reports", "manage_reports", "export_table"]);
const ACCOUNTANT_ALLOWS: ReadonlySet<string> = new Set(["read_reports", "manage_reports", "export_table"]);

export const reportsPolicy: RolePolicy = {
  name: "reports-section-7-defaults",
  /** An area default: after the custom roles of svc-security-roles (negative orders), so a custom role decides first. */
  order: 10,
  decide({ session, action }) {
    if (session.access.role === "member" && MEMBER_ALLOWS.has(action)) return "allow";
    if (session.access.role === "accountant" && ACCOUNTANT_ALLOWS.has(action)) return "allow";
    return "abstain";
  },
};

/** Sharing and scheduled exports need a whole-organisation scope too (section 7, Ramp's "company-wide Reporting access"). */
export function hasWholeOrganisation(scope: { kind: "organisation" } | { kind: "entities"; entityIds: string[] }): boolean {
  return scope.kind === "organisation";
}
