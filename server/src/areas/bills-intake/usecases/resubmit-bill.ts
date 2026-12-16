import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { inTransaction } from "../store.js";
import { billInScope, partsOf } from "./kit.js";

/**
 * POST /v1/bills/{billId}/resubmit (resubmitBill): there is no recall (bill-pay.md section 7); a rejected bill is
 * resubmitted and starts again at step 1: every earlier approval is marked reset. Any other stage: `conflict`.
 */
export async function resubmitBill(ctx: UseCaseContext, billId: string) {
  const { session, pool } = partsOf(ctx);
  return inTransaction(pool, async (sql) => {
    const bill = await billInScope(sql, session, billId, true);
    if (bill.stage !== "rejected") throw new ApiFailure("conflict", `this bill is ${bill.stage}: only a rejected bill is resubmitted`);
    await sql(`UPDATE approval SET reset = true WHERE bill_id = $1 AND entity_id = $2 AND reset = false`, [bill.id, bill.entity_id]);
    await sql(`UPDATE bill SET stage = 'to_approve' WHERE id = $1`, [bill.id]);
    return { id: bill.id, stage: "to_approve", step: 1 };
  });
}
