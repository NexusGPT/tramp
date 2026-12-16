import { registerApprovalSubject } from "../../ports/v2/index.js";
import type { ApprovalDecidedState } from "../../ports/v2/index.js";

const STATE: Record<ApprovalDecidedState, "approved" | "rejected" | "changes_requested"> = { approved: "approved", rejected: "rejected", changes_requested: "changes_requested" };

let registered = false;
/**
 * The expense as a subject of approvals.md (EXP-40: subject type `expense`). When its flow ends a round, the expense
 * takes the flow's outcome in the decision's own transaction; only a submitted expense moves (a second call of the
 * same round changes nothing). The approval of the last step dismisses what is still missing (section 7) by the
 * approvals part's decision, never by this part's own one-step approval, which refuses an expense that has a flow.
 */
export function registerExpenseApprovalSubject(): void {
  if (registered) return;
  registered = true;
  registerApprovalSubject("expense", {
    onDecided: async ({ subjectId, flowState, db }) => {
      await db.query(`UPDATE expense SET state = $2 WHERE id = $1 AND state = 'submitted'`, [subjectId, STATE[flowState]]);
      if (flowState === "approved") {
        await db.query(`UPDATE requirement SET state = 'dismissed' WHERE expense_id = $1 AND state = 'missing'`, [subjectId]);
      }
    },
  });
}
