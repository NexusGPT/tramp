import type { BillStage, BillWarning } from "@tramp/contracts";
import { chainOf } from "./chain.js";
import { whyNotYou } from "./state.js";
import { err, ok, type ChainInput, type Result, type StepNumber, type WhyNotYou } from "./types.js";
import { sameWarnings } from "./warnings.js";

/** What the approve use case writes: one approval row, then the bill's stage. */
export interface ApproveDecision {
  step: StepNumber;
  verdict: "approved";
  warningsShown: BillWarning[];
  nextStage: Extract<BillStage, "to_approve" | "to_pay">;
  /** "approved alone" in lone mode; "step 1 approved" when step 2 follows; "approved" when the chain is done. */
  outcome: "approved alone" | "step 1 approved" | "approved";
}

export interface RejectDecision {
  step: StepNumber;
  verdict: "rejected";
  reason: string;
  nextStage: "rejected";
}

/**
 * A refusal, with the contract's error code (docs/CONTRACT.md "## Errors"):
 * not_allowed — the person may not give this step (creator, role, not their step);
 * conflict — the bill changed meanwhile (other stage, step already given, warnings on screen differ).
 */
export interface Refusal {
  code: "not_allowed" | "conflict";
  why: WhyNotYou | "warnings_changed";
  message: string;
}

const MESSAGES: Record<Refusal["why"], string> = {
  you_added_it: "You added this bill: someone else approves it.",
  not_your_step: "This step is for someone else.",
  needs_finance_lead: "This step needs a finance lead who did not add the bill.",
  already_approved: "This step is already approved.",
  not_in_stage: "This bill is not waiting for an approval.",
  read_only_role: "Your role reads only.",
  warnings_changed: "The warnings of this bill changed. Pull to refresh.",
};

const CONFLICTS: ReadonlySet<Refusal["why"]> = new Set(["already_approved", "not_in_stage", "warnings_changed"]);

function refuse(why: Refusal["why"]): Refusal {
  return { code: CONFLICTS.has(why) ? "conflict" : "not_allowed", why, message: MESSAGES[why] };
}

/**
 * POST /v1/bills/{billId}/approve. `warnings` are the bill's warnings now (billWarnings); `warningsShown`
 * are those on the screen at the tap: they must be the same, or the approver did not see what they approve.
 */
export function decideApprove(
  input: ChainInput,
  viewerId: string,
  warnings: readonly BillWarning[],
  warningsShown: readonly BillWarning[],
): Result<ApproveDecision, Refusal> {
  const chain = chainOf(input);
  const why = whyNotYou(chain, input, viewerId);
  if (why !== null) return err(refuse(why));
  if (!sameWarnings(warningsShown, warnings)) return err(refuse("warnings_changed"));
  const step = chain.currentStep;
  if (step === null) return err(refuse("already_approved"));
  const last = step === chain.stepsTotal;
  return ok({
    step,
    verdict: "approved",
    warningsShown: [...warnings],
    nextStage: last ? "to_pay" : "to_approve",
    outcome: chain.lone ? "approved alone" : last ? "approved" : "step 1 approved",
  });
}

/** POST /v1/bills/{billId}/reject: the person who may give the current step may refuse it instead. */
export function decideReject(input: ChainInput, viewerId: string, reason: string): Result<RejectDecision, Refusal> {
  const chain = chainOf(input);
  const why = whyNotYou(chain, input, viewerId);
  if (why !== null) return err(refuse(why));
  const step = chain.currentStep;
  if (step === null) return err(refuse("already_approved"));
  return ok({ step, verdict: "rejected", reason, nextStage: "rejected" });
}
