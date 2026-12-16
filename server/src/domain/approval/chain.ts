import { APPROVER_ROLES, entitiesInScope, isLonePersonMode } from "@tramp/contracts";
import { isAtOrAboveThreshold, stepsRequired } from "./steps.js";
import { closedChain, givenSteps, liveApprovals, loneChain, NOBODY, type Chain } from "./chain-parts.js";
import type { ChainInput, ChainPerson, StepNumber } from "./types.js";

export { liveApprovals, type Chain } from "./chain-parts.js";

/** Active, a role that approves, and the bill's entity in scope. */
export function isApproverFor(person: ChainPerson, entity: ChainInput["entity"]): boolean {
  if (person.status !== "active" || !APPROVER_ROLES[person.access.role]) return false;
  return entitiesInScope(person, [{ id: entity.id, organisationId: entity.organisationId }]).length === 1;
}

/** The people of the bill's organisation only: a row of another organisation never counts. */
export function organisationPeople(input: ChainInput): ChainPerson[] {
  return input.people.filter((p) => p.organisationId === input.entity.organisationId);
}

export function chainOf(input: ChainInput): Chain {
  const people = organisationPeople(input);
  const lone = isLonePersonMode(people);
  const stage = input.bill.stage;
  const given = givenSteps(liveApprovals(input.approvals));
  const rejected = given[1]?.verdict === "rejected" || given[2]?.verdict === "rejected";
  const approvedCount = given[2]?.verdict === "approved" ? 2 : given[1]?.verdict === "approved" ? 1 : 0;

  if (stage === "to_pay" || stage === "paid" || stage === "rejected") return closedChain(lone, given, rejected || stage === "rejected", approvedCount);

  const open = stage === "to_approve";
  const approvers = people.filter((p) => isApproverFor(p, input.entity)).map((p) => p.id);
  if (lone) return loneChain(open, given, approvedCount, approvers);

  const stepsTotal = stepsRequired(input.bill.total, input.entity.approvalThreshold, false);
  const currentStep: StepNumber | null = rejected || approvedCount >= stepsTotal ? null : approvedCount === 0 ? 1 : 2;
  const creator = input.bill.createdBy;
  const step1Pool = approvers.filter((id) => id !== creator);
  const financeLeads = new Set(people.filter((p) => p.access.role === "finance_lead").map((p) => p.id));
  const step2Pool = step1Pool.filter((id) => financeLeads.has(id));
  const inLineOf = (step: StepNumber, line: readonly string[]): ReadonlySet<string> => {
    const g = given[step];
    return g ? new Set([g.personId]) : new Set(line);
  };
  const noApprover = step1Pool.length === 0;
  const base = { lone, open, stepsTotal, currentStep, given, rejected, noApprover, step1Waived: false };

  if (stepsTotal === 1 || noApprover) {
    // noApprover: the creator is the only possible approver of a team bill (contract: blocked_needs_approver).
    return {
      ...base, blocked: false,
      mayGive: { 1: currentStep === 1 && !noApprover ? new Set(step1Pool) : NOBODY, 2: NOBODY },
      inLine: { 1: inLineOf(1, step1Pool), 2: stepsTotal === 2 ? inLineOf(2, []) : NOBODY },
    };
  }

  const step1Giver = given[1]?.verdict === "approved" ? given[1].personId : null;
  // Step 2 never goes to the person who gave step 1: two approvals are two people.
  const step2Line = step2Pool.filter((id) => id !== step1Giver);
  // The only finance lead added it: the bill waits from step 1 and nobody approves (contract "## Organisation
  // model"). Once step 1 is given, it waits when no finance lead but its giver is left.
  const blocked = !rejected && (step1Giver === null ? step2Pool.length === 0 : step2Line.length === 0);
  // Step 1 goes to a person who leaves a finance lead free for step 2 (Delvaux: Camille, not Marc).
  const preferred = step1Pool.filter((id) => step2Pool.some((q) => q !== id));
  // Nobody does: the only approver besides the creator is ONE finance lead (a team of a member and a finance lead).
  // Step 1 is not needed; that finance lead's approval is step 2 and completes the bill (lead's ruling, 15 Dec).
  const step1Waived = step1Giver === null && !blocked && !rejected && preferred.length === 0;
  const step1Line = step1Waived || (step1Giver === null && blocked) ? [] : preferred;
  const now: StepNumber | null = step1Waived && currentStep === 1 ? 2 : currentStep;
  return {
    ...base, currentStep: now, blocked, step1Waived,
    mayGive: {
      1: now === 1 && !blocked ? new Set(step1Line) : NOBODY,
      2: now === 2 && !blocked ? new Set(step2Line) : NOBODY,
    },
    inLine: { 1: inLineOf(1, step1Line), 2: inLineOf(2, step2Line) },
  };
}

/** A closed, approved bill whose total needs two steps but got one: it was approved alone. */
export function wasApprovedAlone(chain: Chain, input: ChainInput): boolean {
  return !chain.open && !chain.rejected && chain.stepsTotal === 1 && isAtOrAboveThreshold(input.bill.total, input.entity.approvalThreshold);
}
