import { type CoreDatabase } from "../../../core/index.js";
import type { Session } from "../../../ports/context.js";
import { ApiFailure } from "../../../ports/http.js";
import { BULK_APPROVE_MAX } from "../domain/constants.js";
import { decideFromPort } from "./port-decide.js";

export type BulkOutcome = { subjectId: string; outcome: "approved" | "skipped" | "refused"; reason?: string };
export interface PortBulkInput {
  session: Session;
  items: Array<{ subjectType: string; subjectId: string }>;
}

/**
 * `approvals.bulkApprove` of the area port (svc-pay-backs PAY-31): each item is one approve as the session's person,
 * in its own transaction, with the port decide's checks (never one's own item, no step skipped, a warning is approved
 * on its screen). Each flow it ends tells its subject (decideIn) and runs its after-commit steps. Outcomes, in order:
 * approved (the person's approval is written); skipped (nothing to approve now: no open approval, not this person's
 * turn yet, already decided, a warning); refused (the rules refuse this person). At most BULK_APPROVE_MAX items.
 */
export async function bulkApproveFromPort(db: CoreDatabase, clock: { now(): string; today(): string }, input: PortBulkInput): Promise<BulkOutcome[]> {
  if (input.items.length > BULK_APPROVE_MAX) throw new ApiFailure("invalid", `at most ${BULK_APPROVE_MAX} items`, { fields: [{ path: "/items", problem: "too many" }] });
  const out: BulkOutcome[] = [];
  for (const item of input.items) {
    try {
      await decideFromPort(db, clock, { session: input.session, subjectType: item.subjectType, subjectId: item.subjectId, verdict: "approve" });
      out.push({ subjectId: item.subjectId, outcome: "approved" });
    } catch (e) {
      if (!(e instanceof ApiFailure)) throw e;
      out.push({ subjectId: item.subjectId, outcome: e.code === "not_found" || e.code === "conflict" ? "skipped" : "refused", reason: e.message });
    }
  }
  return out;
}
