import { at } from "../../kit.js";
import { money, type V2Records } from "../../v2/kit.js";
import { AURORE, CAMILLE, IBAN, LUMEN, MARC, ORG } from "../group.js";
import { P, V2ID } from "./ids.js";

/**
 * Camille, then Marc for bills of €500 and more: the Delvaux bill's two steps (APR-1, SUP-1, AI-3, NOTE-2), in the
 * seed's first tree form, kept for step BUD-2 (steps.ts builds version 2 from it). Version 1 of Aurore's policy holds
 * the same two steps as version 1's rule (`version_1_bill_rule`): Aurore's approvers are Camille and Marc.
 */
export const AURORE_BILLS_TWO_STEPS = { steps: [{ position: 1, approver: { person: CAMILLE } }, { position: 2, approver: { person: MARC }, when: { amountFrom: { cents: 50000, currency: "EUR" } } }] };
/** The trees in force (the approvals engine's `nodes` form, server/src/areas/approvals/domain/tree.ts). */
const VERSION_1_RULE = { nodes: [{ id: "version-1", kind: "version_1_bill_rule" }] };
const MANAGER_APPROVES = { nodes: [{ id: "manager", kind: "require_approval", mode: "require_any", approvers: [{ kind: "manager" }] }] };
/** Every role signs in with the email code (security-roles.md, the default). */
const EMAIL_CODE = { finance_lead: ["email_code"], member: ["email_code"], accountant: ["email_code"], employee: ["email_code"] };

/**
 * The Delvaux bill of version 1 (bill_dt2026118, €1,633.46, step 1 of 2) in version 2's approval engine,
 * its new-bank-account flag and its supplier accounts (APR-1, SUP-1, BUD-2, AI-3), and the 2026 budget lines
 * of BUD-2 with their links (invented values of approvals.md, vendors.md and budgets.md section 10), plus the
 * organisation records SEC-1, NOTE-1 and AIC-4 name: departments, a location, the security settings (one per
 * organisation, DM-Q6) and Camille's notice preferences.
 * The two policies are Aurore's and Lumen's policies in force (not the built-in fallback of a subject type, which the
 * engine creates itself with purpose `named`). The Delvaux flow is in the form the engine keeps for a bill on version
 * 1's rule (node version-1-step-N, position N-1); it holds Camille's task, and the engine adds step 2 on first read.
 * The Delvaux bill came by mail: its requester and creator are its supplier.
 */
const base = { organisationId: ORG };
const DELVAUX_BILL = "bill_dt2026118";

export function v2Approvals(): V2Records {
  return {
    approval_policy_version: [
      { ...base, id: V2ID.aurBillsPolicyVersion, policyId: V2ID.aurBillsPolicy, number: 1, tree: VERSION_1_RULE, state: "published", writtenBy: MARC, publishedAt: at("2026-11-01", "09:00"), reviewedBy: null, changeNote: null },
      { ...base, id: "apv_lumenpb01", policyId: "apol_lumenpb01", number: 1, tree: MANAGER_APPROVES, state: "published", writtenBy: MARC, publishedAt: at("2026-11-01", "09:00"), reviewedBy: null, changeNote: null },
    ],
    approval_policy: [
      { ...base, id: V2ID.aurBillsPolicy, purpose: "entity", entityId: AURORE, subjectType: "bill", name: "Centre Aurore bills", currentVersionId: V2ID.aurBillsPolicyVersion, isDefault: false, createdBy: MARC },
      { ...base, id: "apol_lumenpb01", purpose: "entity", entityId: LUMEN, subjectType: "pay_back", name: "Centre Lumen pay-backs", currentVersionId: "apv_lumenpb01", isDefault: false, createdBy: MARC },
    ],
    approval_flow: [{
      ...base, id: V2ID.delvauxFlow, entityId: AURORE, subjectType: "bill", subjectId: DELVAUX_BILL, policyVersionId: V2ID.aurBillsPolicyVersion,
      round: 1, state: "pending", mode: "team", requesterId: "sup_delvaux01", creatorId: "sup_delvaux01", amount: money(163346), budgetSnapshot: null,
      submittedAt: at("2026-11-12", "09:00"), decidedAt: null,
    }],
    approval_task: [{
      ...base, id: V2ID.delvauxTask1, flowId: V2ID.delvauxFlow, nodeId: "version-1-step-1", position: 0, kind: "require_any", minCount: null, eligibleIds: [CAMILLE],
      ownerId: null, deadline: null, onOverdue: "nothing", overdueHandledAt: null, timeoutAt: null, state: "waiting",
      escalatedAt: null, waitsFor: null, aiFindings: null, outside: null,
    }],
    bill_alert: [{
      ...base, id: V2ID.delvauxAlert, billId: DELVAUX_BILL, kind: "new_bank_account", severity: "red",
      detail: "BE34 0019 9471 8821 was never paid. Last paid: BE71 0961 2345 6760.", dismissedBy: null, dismissedAt: null, dismissReason: null,
    }],
    bill_line: [{
      ...base, id: V2ID.delvauxLine, billId: DELVAUX_BILL, position: 1, kind: "expense", description: "Transport and logistics, November 2026",
      amount: money(163346), vatAmount: money(28349), itemName: null, quantityMilli: null, unitPrice: null, poLineId: null, retainagePercentBp: null, retainage: null, splitTemplateId: null, scheduleId: null,
    }],
    supplier_bank_account: [
      { ...base, id: V2ID.delvauxOldAccount, supplierId: "sup_delvaux01", iban: IBAN.delvauxOld, holderName: "Delvaux Transport & Logistique BVBA", bic: null, state: "known", source: "bank_seen", firstPaidOn: "2026-10-08", lastPaidOn: "2026-10-08", firstPaidMovementId: "mv_dt20261008", holderCheck: "not_checked" },
      { ...base, id: V2ID.delvauxNewAccount, supplierId: "sup_delvaux01", iban: IBAN.delvauxNew, holderName: "Delvaux Transport & Logistique BVBA", bic: null, state: "pending", source: "bill", firstPaidOn: null, lastPaidOn: null, firstPaidMovementId: null, holderCheck: "not_checked" },
    ],
    supplier_change: [{ ...base, id: V2ID.delvauxChange, supplierId: "sup_delvaux01", kind: "edit", fields: [{ field: "iban", old: IBAN.delvauxOld, new: IBAN.delvauxNew }], source: "bill", requestedBy: null, state: "pending" }],
    budget: [{ ...base, id: V2ID.budget2026, name: "2026 operating budget", currency: "EUR", firstMonth: "2026-01", lastMonth: "2026-12", interval: "monthly",
      levels: ["entity", "cost_centre", "ledger_account"], state: "active", sourceFileKey: null, createdBy: MARC, activatedBy: MARC }],
    budget_owner: [{ ...base, id: "bdo_nora6130", budgetLineId: V2ID.budgetAur6130, personId: P.nora, access: "manage", alertPercent: 80 }],
    budget_line: [
      { ...base, id: V2ID.budgetAur6130, budgetId: V2ID.budget2026, parentLineId: null, path: ["Centre Aurore", "Operations", "6130 Transport"], isOther: false, entityId: AURORE, supplierId: null, plan: { monthly: money(200000) } },
      { ...base, id: V2ID.budgetLum6130, budgetId: V2ID.budget2026, parentLineId: null, path: ["Centre Lumen", "Operations", "6130 Transport"], isOther: false, entityId: LUMEN, supplierId: null, plan: { monthly: money(150000) } },
    ],
    budget_link: [
      { ...base, id: "bdk_dt2026118", budgetId: V2ID.budget2026, subjectType: "bill_line", subjectId: V2ID.delvauxLine, budgetLineId: V2ID.budgetAur6130, source: "match", budgetOnly: false, setBy: null },
    ],
    notice_preference: ["push", "slack", "email"].map((channel) => ({
      ...base, id: `npf_cam${channel}1`, personId: CAMILLE, group: "personal_activity", channel, on: channel !== "email", rhythm: "immediate", updatedAt: at("2026-11-16", "18:00"),
    })),
    department: [
      { ...base, id: V2ID.depOperations, name: "Operations", costCentreCode: null, archivedAt: null, source: "hand" },
      { ...base, id: V2ID.depSupport, name: "Support", costCentreCode: null, archivedAt: null, source: "hand" },
      { ...base, id: V2ID.depReports, name: "Reports", costCentreCode: null, archivedAt: null, source: "hand" },
    ],
    location: [{ ...base, id: V2ID.locAuroreSite, entityId: AURORE, name: "Aurore site", archivedAt: null, source: "hand" }],
    security_setting: [
      { id: "secs_demogroup", organisationId: ORG, methodsByRole: EMAIL_CODE, methodExceptions: null, strictTwoStep: false, inviteExpiryDays: 7, scimRemovalWaitDays: 30 },
      { id: "secs_team00001", organisationId: "org_team00001", methodsByRole: EMAIL_CODE, methodExceptions: null, strictTwoStep: false, inviteExpiryDays: 7, scimRemovalWaitDays: 30 },
      { id: "secs_solo00001", organisationId: "org_solo00001", methodsByRole: EMAIL_CODE, methodExceptions: null, strictTwoStep: false, inviteExpiryDays: 7, scimRemovalWaitDays: 30 },
    ],
  };
}
