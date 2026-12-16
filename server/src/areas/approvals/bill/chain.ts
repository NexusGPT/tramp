import type { V2 } from "@tramp/contracts";
import { chainOf, isApproverFor, modeOf, organisationPeopleOf, whyNotYou, type ChainInput } from "./v1.js";
import { WORDS } from "../domain/constants.js";

/**
 * A bill under the default policy (version 1's rule, rule 2) seen as a version 2 flow. Pure: it reads version 1's
 * chain (server/src/domain/approval) and adds the one difference approvals.md asks for (rules 2 and 6, HR-APR-03):
 * when only step 2 lacks a finance lead, step 1 still opens to any approver but the creator, and the flow then waits
 * at step 2 with "needs a second finance lead". Version 1 blocks from step 1 (contract "## Organisation model"):
 * flagged in the handoff.
 */
export type StepStatus = "waiting" | "approved" | "rejected" | "skipped";
export interface BillStep {
  position: number;
  status: StepStatus;
  eligible: string[];
  givenBy: string | null;
  at: string | null;
  label: string;
}
export interface BillFlowView {
  open: boolean;
  mode: V2.ApprovalFlow["mode"];
  /** The sentence of a blocked or lone flow, else null. */
  modeText: string | null;
  steps: BillStep[];
  /** The 0-based position waiting now, or null. */
  current: number | null;
}

/** Rules 2 and 6: step 1 of a two-step bill stays open while step 2 has no finance lead but the creator. */
export function stepOneOpenWhileBlocked(input: ChainInput, personId: string): boolean {
  const chain = chainOf(input);
  if (!chain.open || chain.lone || !chain.blocked || chain.stepsTotal !== 2 || chain.given[1] !== undefined) return false;
  if (personId === input.bill.createdBy) return false;
  const p = organisationPeopleOf(input).find((x) => x.id === personId);
  return p !== undefined && isApproverFor(p, input.entity);
}
function stepOnePool(input: ChainInput): string[] {
  return organisationPeopleOf(input).filter((p) => p.id !== input.bill.createdBy && isApproverFor(p, input.entity)).map((p) => p.id);
}

/** May this person give the step waiting now? Version 1's answer, widened by stepOneOpenWhileBlocked. */
export function billMayAct(input: ChainInput, personId: string): boolean {
  return whyNotYou(chainOf(input), input, personId) === null || stepOneOpenWhileBlocked(input, personId);
}

export function billFlowView(input: ChainInput): BillFlowView {
  const chain = chainOf(input);
  const v1Mode = modeOf(chain, input);
  const mode: BillFlowView["mode"] = v1Mode === "two_steps" || v1Mode === "one_step" ? "team" : v1Mode;
  const blockedAtOne = chain.open && chain.blocked && chain.given[1] === undefined && chain.stepsTotal === 2;
  const steps: BillStep[] = [];
  for (let s = 1 as 1 | 2; s <= chain.stepsTotal; s = (s + 1) as 1 | 2) {
    const g = chain.given[s];
    const waived = s === 1 && chain.step1Waived && g === undefined;
    const status: StepStatus = g ? g.verdict : waived || !chain.open ? "skipped" : "waiting";
    const eligible = s === 1 && blockedAtOne ? stepOnePool(input) : [...(chain.mayGive[s].size > 0 ? chain.mayGive[s] : chain.inLine[s])];
    const label = chain.lone ? WORDS.alone : waived ? WORDS.waived : s === 1 ? "Any approver but the person who added it" : "A finance lead, from the entity's threshold";
    steps.push({ position: s - 1, status, eligible: g ? [g.personId] : eligible, givenBy: g?.personId ?? null, at: g?.at ?? null, label });
  }
  const current = blockedAtOne ? 0 : chain.currentStep === null || !chain.open ? null : chain.currentStep - 1;
  const modeText = chain.lone || mode === "alone" ? WORDS.alone : chain.noApprover ? WORDS.needsApprover : chain.blocked ? WORDS.needsFinanceLead : null;
  return { open: chain.open, mode, modeText, steps, current };
}

/** Rule 9's round of a bill: 1, plus one for each earlier round whose step 1 approval a change reset. */
export function billRound(approvals: ReadonlyArray<{ step: number; reset: boolean }>): number {
  return 1 + approvals.filter((a) => a.reset && a.step === 1).length;
}
