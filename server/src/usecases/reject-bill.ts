import type { BillsApi } from "@tramp/contracts";
import type { z } from "zod";
import { rejectBillThroughFlow } from "../areas/approvals/usecases/v1-approve.js";
import { dbOf, sessionOf } from "../core/index.js";
import type { RouteInput, UseCaseContext } from "../ports/index.js";
import { billDetail } from "./get-bill.js";
import { sqlOf } from "./list-bills.js";

/**
 * POST /v1/bills/{billId}/reject: Reject the bill with a reason. Only the person who may give the current step
 * may refuse it (domain-approval decideReject). Through the approval engine (svc-approvals, granted by master
 * de3d293d): one transaction opens or brings in line the bill's flow, locks it and the bill row, writes one rejected
 * approval row naming its flow, task and round, sets the stage rejected, and tells the bill's subject.
 */
export async function rejectBill(
  ctx: UseCaseContext,
  input: RouteInput<z.infer<typeof BillsApi.BillParams>, undefined, z.infer<typeof BillsApi.RejectBillBody>>,
): Promise<z.infer<typeof BillsApi.BillDetail>> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  await rejectBillThroughFlow(db, session, { now: ctx.ports.clock.now(), today: ctx.ports.clock.today() }, input.params.billId, input.body.reason);
  return billDetail(ctx, sqlOf(db.pool), input.params.billId);
}
