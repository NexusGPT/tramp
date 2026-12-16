import type { BillsApi } from "@tramp/contracts";
import type { z } from "zod";
import { approveBillThroughFlow } from "../areas/approvals/usecases/v1-approve.js";
import { dbOf, sessionOf } from "../core/index.js";
import type { RouteInput, UseCaseContext } from "../ports/index.js";
import { billDetail } from "./get-bill.js";
import { sqlOf } from "./list-bills.js";

/**
 * POST /v1/bills/{billId}/approve: Approve the current step. The creator never approves (except alone).
 * Through the approval engine (svc-approvals, granted by master c261fab1): one transaction opens or brings in line
 * the bill's flow, locks the flow and the bill row, lets domain-approval decide with version 1's chain (who may give
 * this step, the warnings on screen equal the bill's), asks every registered bill approval guard before any write
 * (core-seams-v2, HR-PUR-01, PUR-46: 403 with the guard's text), then writes ONE approval row naming its flow, task
 * and round, then the stage. Two taps at the same moment: the second waits for the lock, re-reads, and is refused
 * (conflict). The service decides; the phone's youMayApprove is only a display.
 */
export async function approveBill(
  ctx: UseCaseContext,
  input: RouteInput<z.infer<typeof BillsApi.BillParams>, undefined, z.infer<typeof BillsApi.ApproveBillBody>>,
): Promise<z.infer<typeof BillsApi.BillDetail>> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  await approveBillThroughFlow(db, session, { now: ctx.ports.clock.now(), today: ctx.ports.clock.today() }, input.params.billId, input.body.warningsShown);
  return billDetail(ctx, sqlOf(db.pool), input.params.billId);
}
