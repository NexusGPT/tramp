import type { CoreDatabase } from "../../../core/index.js";
import type { Session } from "../../../ports/context.js";
import { decideBill } from "../bill/decide.js";
import { flowOfSubject } from "../store/flows.js";
import { syncBills, withTransaction } from "./common.js";
import { decideIn } from "./decide.js";
import { afterCommit } from "./after-commit.js";

/**
 * Version 1's POST /v1/bills/{billId}/approve through the approval engine (granted by master c261fab1): the bill's flow
 * is opened or brought in line first, then the step waiting now is approved by the one decision path, so version 1
 * and version 2 write the same rows (flow, task, round) and the flow's end reaches the bill's subject handler. Version 1
 * keeps its own chain (`widen: false`): no self-approval, the €500 second step, the bill blocked from step 1 while its
 * only finance lead added it (HR-06, BILL-005), Pay refused at step 1 of 2. Every bill guard runs before any write
 * (bill/decide.ts, usecases/decide.ts). A bill with no open flow (not waiting) answers version 1's own refusal.
 */
export async function approveBillThroughFlow(db: CoreDatabase, session: Session, clock: { now: string; today: string }, billId: string, warningsShown: readonly string[]): Promise<void> {
  await throughFlow(db, session, clock, billId, "approved", { warningsShown, reason: null });
}

/**
 * Version 1's POST /v1/bills/{billId}/reject the same way (granted by master de3d293d): the rejection is the flow's
 * decision, its row names the flow, task and round, and the bill's subject is told inside the transaction; version
 * 1's chain decides who may refuse and version 1's answers stay (not_allowed, conflict, the bill rejected).
 */
export async function rejectBillThroughFlow(db: CoreDatabase, session: Session, clock: { now: string; today: string }, billId: string, reason: string): Promise<void> {
  await throughFlow(db, session, clock, billId, "rejected", { warningsShown: [], reason });
}

async function throughFlow(db: CoreDatabase, session: Session, clock: { now: string; today: string }, billId: string, verdict: "approved" | "rejected", d: { warningsShown: readonly string[]; reason: string | null }): Promise<void> {
  await withTransaction(db, async (client) => {
    await syncBills(client, session, clock.now, [billId]);
    const flow = await flowOfSubject(client, session.organisationId, "bill", billId);
    if (flow !== null && flow.state === "pending") {
      await decideIn(client, session, clock, flow.id, verdict, { taskId: null, warningsShown: d.warningsShown, reason: d.reason, asException: false, widen: false });
      return;
    }
    await decideBill(client, session, billId, { verdict, warningsShown: d.warningsShown, reason: d.reason, widen: false, flow: null }, clock.now);
  });
  await afterCommit(db, clock.now, billId);
}
