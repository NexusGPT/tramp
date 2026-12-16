import type { ChainApproval, StepNumber } from "./types.js";

/**
 * The chain of one bill at this moment, computed from the people and the live approval rows.
 * One approver approves alone (the accountant does not count); in a team, a bill at or
 * above the threshold needs a second approval from a finance lead who did not add it; if no such finance lead
 * exists, the bill waits. The creator never approves, except in lone mode.
 */
export interface Chain {
  lone: boolean;
  /** The bill's stage takes approvals (to_approve). */
  open: boolean;
  stepsTotal: StepNumber;
  currentStep: StepNumber | null;
  /** The live (not reset) approval given at each step, approved or rejected. */
  given: Partial<Record<StepNumber, ChainApproval>>;
  rejected: boolean;
  /** Who may give each step now. Empty when the step is given or nobody can. */
  mayGive: Record<StepNumber, ReadonlySet<string>>;
  /** Who is in line for each step, for the screen's "expected" (a given step: its giver). */
  inLine: Record<StepNumber, ReadonlySet<string>>;
  /** A two-step bill with no finance lead who could give step 2: it waits. */
  blocked: boolean;
  /** Nobody but the creator could approve it (blocked_needs_approver): it waits, nobody approves. */
  noApprover: boolean;
  /** Step 1 is not needed: the only approver besides the creator is one finance lead, whose approval is step 2. */
  step1Waived: boolean;
}

export const NOBODY: ReadonlySet<string> = new Set<string>();

export function liveApprovals(approvals: readonly ChainApproval[]): ChainApproval[] {
  return approvals.filter((a) => !a.reset);
}

/** The latest live row of each step (a reset row is already filtered out). */
export function givenSteps(live: readonly ChainApproval[]): Partial<Record<StepNumber, ChainApproval>> {
  const out: Partial<Record<StepNumber, ChainApproval>> = {};
  for (const a of live) {
    const prev = out[a.step];
    if (!prev || Date.parse(a.at) >= Date.parse(prev.at)) out[a.step] = a;
  }
  return out;
}

/**
 * Lone mode: one approval closes the chain, and the lone person may approve a bill they added. If a step 1
 * was given while the team existed (then the others left), the lone person gives step 2 and closes it.
 */
export function loneChain(open: boolean, given: Chain["given"], approvedCount: number, approvers: readonly string[]): Chain {
  const currentStep: StepNumber = approvedCount >= 1 ? 2 : 1;
  const set = new Set(approvers);
  const g1 = given[1];
  return {
    lone: true,
    open,
    stepsTotal: currentStep,
    currentStep,
    given,
    rejected: false,
    blocked: false,
    noApprover: false,
    step1Waived: false,
    mayGive: { 1: open && currentStep === 1 ? set : NOBODY, 2: open && currentStep === 2 ? set : NOBODY },
    inLine: { 1: g1 ? new Set([g1.personId]) : set, 2: currentStep === 2 ? set : NOBODY },
  };
}

/**
 * A bill past the chain (to_pay, paid, rejected) keeps the steps it was approved with: when a second
 * approver joins, an approved bill stays approved. Nothing is approvable.
 */
export function closedChain(lone: boolean, given: Chain["given"], rejected: boolean, approvedCount: number): Chain {
  const stepsTotal: StepNumber = given[2] || approvedCount === 2 ? 2 : 1;
  const inLine = (s: StepNumber): ReadonlySet<string> => {
    const g = given[s];
    return g ? new Set([g.personId]) : NOBODY;
  };
  return {
    lone, open: false, stepsTotal, currentStep: null, given, rejected, blocked: false, noApprover: false,
    step1Waived: !!given[2] && !given[1],
    mayGive: { 1: NOBODY, 2: NOBODY },
    inLine: { 1: inLine(1), 2: inLine(2) },
  };
}

