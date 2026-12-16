import type { PolicyTree } from "./tree.js";

/**
 * The starting policies of APR-03 (createPolicy `startFrom`), and the default of each subject type (rule 16: used when
 * neither a spending limit, a program nor the entity names a policy).
 */
export const STARTS = {
  empty: { nodes: [] },
  /** Version 1's rule (rule 2): step 1 any approver but the creator; from the entity's threshold a finance lead too. */
  version_1_bill_rule: { nodes: [{ id: "version-1", kind: "version_1_bill_rule" }] },
  managers_approve_pay_backs: { nodes: [{ id: "manager", kind: "require_approval", mode: "require_any", approvers: [{ kind: "manager" }] }] },
  managers_approve_everything: { nodes: [{ id: "manager", kind: "require_approval", mode: "require_any", approvers: [{ kind: "manager" }] }] },
  finance_leads_approve_everything: { nodes: [{ id: "finance-lead", kind: "require_approval", mode: "require_any", approvers: [{ kind: "role", role: "finance_lead" }] }] },
} as const satisfies Record<string, PolicyTree>;
export type StartName = keyof typeof STARTS;
export const START_NAMES = Object.keys(STARTS) as StartName[];

/**
 * The default of a subject type. Bills: version 1's rule. Pay-backs: the requester's manager (person.reports_to; with
 * no manager, the fallback group). Every other type: the finance leads.
 */
export function typeDefault(subjectType: string): StartName {
  if (subjectType === "bill") return "version_1_bill_rule";
  return subjectType === "pay_back" ? "managers_approve_pay_backs" : "finance_leads_approve_everything";
}

/** The name of a built-in default policy, as the policy list shows it. */
export function defaultName(subjectType: string): string {
  if (subjectType === "bill") return "Bills: version 1's rule";
  return subjectType === "pay_back" ? "Pay-backs: managers approve" : `${subjectType.replace(/_/g, " ")}: finance leads approve`;
}
