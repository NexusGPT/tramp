import { APPROVER_ROLES, formatEuro, type Money } from "@tramp/contracts";
import { chainOf, organisationPeople, wasApprovedAlone, type Chain } from "./chain.js";
import type { ApprovalMode, ApprovalState, ChainInput, ChainPerson, StepNumber, WhyNotYou } from "./types.js";

/** The screen's sentence for lone mode (PRD: "You approve alone"). */
export const ALONE_RULE = "You approve alone";
/** Step 1 when the only approver besides the creator is one finance lead: their approval is step 2. */
export const WAIVED_RULE = "Not needed · no other approver";

/**
 * GET /v1/bills/{billId} `approval`, and the `needsYou` of the bill lists and To do (youMayApprove).
 * `viewerId` is the session's person. Computed at each read, never stored.
 */
export function approvalState(input: ChainInput, viewerId: string): ApprovalState {
  const chain = chainOf(input);
  const why = whyNotYou(chain, input, viewerId);
  const steps: StepNumber[] = chain.stepsTotal === 2 ? [1, 2] : [1];
  return {
    mode: modeOf(chain, input),
    stepsTotal: chain.stepsTotal,
    // to_check: step 1 comes next once checked · to_pay, paid, rejected: null (chainOf already says so).
    currentStep: chain.currentStep,
    steps: steps.map((s) => stepView(chain, input, s)),
    youMayApprove: why === null,
    whyNotYou: why,
  };
}

export function modeOf(chain: Chain, input: ChainInput): ApprovalMode {
  if (chain.lone || wasApprovedAlone(chain, input)) return "alone";
  if (chain.noApprover) return "blocked_needs_approver";
  if (chain.blocked) return "blocked_needs_second_finance_lead";
  return chain.stepsTotal === 2 ? "two_steps" : "one_step";
}

/** Why this person may not give the current step; null = they may. The order is the screen's priority. */
export function whyNotYou(chain: Chain, input: ChainInput, viewerId: string): WhyNotYou | null {
  if (!chain.open) return "not_in_stage";
  const viewer = organisationPeople(input).find((p) => p.id === viewerId);
  if (!viewer || viewer.status !== "active" || !APPROVER_ROLES[viewer.access.role]) return "read_only_role";
  if (chain.currentStep === null) return "already_approved";
  if (chain.mayGive[chain.currentStep].has(viewerId)) return null;
  if (!chain.lone && input.bill.createdBy === viewerId) return "you_added_it";
  if (gaveAStep(chain, viewerId)) return "already_approved";
  if (chain.noApprover) return "not_your_step";
  if (chain.blocked) return "needs_finance_lead";
  if (chain.currentStep === 2 && viewer.access.role !== "finance_lead") return "needs_finance_lead";
  return "not_your_step";
}

function gaveAStep(chain: Chain, personId: string): boolean {
  return chain.given[1]?.personId === personId || chain.given[2]?.personId === personId;
}

function stepView(chain: Chain, input: ChainInput, step: StepNumber): ApprovalState["steps"][number] {
  const g = chain.given[step];
  const line = [...chain.inLine[step]];
  const expectedId = g ? g.personId : line.length === 1 ? (line[0] ?? null) : null;
  const expectedPerson = expectedId ? organisationPeople(input).find((p) => p.id === expectedId) : undefined;
  return {
    step,
    rule: ruleOf(chain, input, step, expectedPerson),
    expected: expectedId ? input.refOf(expectedId) : null,
    verdict: g ? g.verdict : null,
    by: g ? input.refOf(g.personId) : null,
    at: g ? g.at : null,
  };
}

/**
 * The step's label: lone → "You approve alone"; step 1 → the expected person's job title, else "Member";
 * step 2 → "<job title or Finance lead> · bills of €500 and more" (the contract examples' wording).
 */
export function ruleOf(chain: Chain, input: ChainInput, step: StepNumber, expected: ChainPerson | undefined): string {
  if (chain.lone || (step === 1 && wasApprovedAlone(chain, input))) return ALONE_RULE;
  if (step === 1 && chain.step1Waived) return WAIVED_RULE;
  const title = expected?.jobTitle ?? null;
  if (step === 1) return title ?? "Member";
  return `${title ?? "Finance lead"} · bills of ${euroLabel(input.entity.approvalThreshold)} and more`;
}

/** €500 for whole euros, €499.99 otherwise. */
export function euroLabel(m: Money): string {
  const full = formatEuro(m);
  return m.cents % 100 === 0 ? full.slice(0, -3) : full;
}
