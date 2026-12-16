import { z } from "zod";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { inTransaction } from "../store.js";
import { billInScope, partsOf } from "./kit.js";

/**
 * POST and DELETE /v1/bills/{billId}/hold (holdBill, releaseBillHold): a held bill gets no new order (bill-pay.md
 * section 7). An order already handed to the person's bank app cannot be pulled back by tramp: `conflict`, "cancel
 * in your bank". Releasing a hold that is not there changes nothing.
 */
export const HoldBody = z.object({ reason: z.string().trim().max(500).optional() }).strict();

export async function holdBill(ctx: UseCaseContext, billId: string, body: z.infer<typeof HoldBody>, held: boolean) {
  const { session, pool } = partsOf(ctx);
  return inTransaction(pool, async (sql) => {
    const bill = await billInScope(sql, session, billId, true);
    if (held) {
      const handed = await sql<{ n: number }>(`SELECT count(*)::int AS n FROM payment_order WHERE bill_id = $1 AND state = 'handed_to_bank_app'`, [bill.id]);
      if ((handed[0]?.n ?? 0) > 0) throw new ApiFailure("conflict", "an order of this bill is already in the bank app: cancel it in your bank");
      if (bill.stage === "paid") throw new ApiFailure("conflict", "a paid bill is not held");
    }
    const rows = await sql<{ held: boolean; hold_reason: string | null; held_by: string | null; held_at: string | null }>(
      held
        ? `UPDATE bill SET held = true, hold_reason = $2, held_by = $3, held_at = $4::timestamptz WHERE id = $1 RETURNING held, hold_reason, held_by, held_at`
        : `UPDATE bill SET held = false, hold_reason = NULL, held_by = NULL, held_at = NULL WHERE id = $1 RETURNING held, hold_reason, held_by, held_at`,
      held ? [bill.id, body.reason?.length ? body.reason : null, session.personId, ctx.ports.clock.now()] : [bill.id],
    );
    const r = rows[0];
    return { id: bill.id, stage: bill.stage, held: r?.held ?? held, holdReason: r?.hold_reason ?? null, heldBy: r?.held_by ?? null, heldAt: r?.held_at ?? null };
  });
}
