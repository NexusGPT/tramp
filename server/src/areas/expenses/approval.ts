import type { Session } from "../../ports/index.js";
import { ApiFailure } from "../../ports/index.js";
import { areaPort } from "../../ports/v2/index.js";
import type { Db } from "./db.js";
import type { ExpenseFacts } from "./load.js";
import { requirementsOf, setRequirement } from "./requirements.js";

/** The approvals port of svc-approvals, or null while it is not registered. */
export function approvalsPort() {
  try {
    return areaPort("approvals");
  } catch {
    return null;
  }
}

/**
 * Why `session` may not decide this expense, or null (EXP-40, spine 4): nobody approves their own expense, except
 * the one approver of an organisation of one ("approves alone and the screen says so"). Called for every decision.
 */
export function refusalOf(session: Session, x: ExpenseFacts): string | null {
  if (x.spenderPersonId === session.personId && !session.loneMode) return "nobody approves their own expense: another person decides it";
  return null;
}

/**
 * One approval (EXP-36, EXP-40). An expense whose approval flow runs in approvals.md is decided there (approveItem);
 * one with no flow is decided here in one step. The last approval dismisses every requirement still missing
 * (section 7). Never creates a payment order: tramp moves no money (EXP-H4).
 */
export async function approveOne(db: Db, session: Session, x: ExpenseFacts): Promise<void> {
  const refusal = refusalOf(session, x);
  if (refusal !== null) throw new ApiFailure("not_allowed", refusal);
  if (x.state !== "submitted") throw new ApiFailure("conflict", `this expense is ${x.state.replace("_", " ")}, not waiting for approval`);
  const flow = await approvalsPort()?.stateOf({ subjectType: "expense", subjectId: x.id });
  if (flow) throw new ApiFailure("conflict", `this expense is decided in its approval flow ${flow.flowId}`);
  for (const r of await requirementsOf(db, x)) if (r.state === "missing") await setRequirement(db, x, r.kind, "dismissed", session.personId);
  await db.query(`UPDATE expense SET state = 'approved' WHERE id = $1 AND state = 'submitted'`, [x.id]);
}
