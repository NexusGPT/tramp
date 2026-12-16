import { z } from "zod";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { areaPort } from "../../../ports/v2/index.js";
import { Words } from "../input.js";
import { inTransaction } from "../store.js";
import { billInScope, partsOf } from "./kit.js";

/**
 * POST /v1/bills/{billId}/archive (archiveBill): archive is final. Refused (`not_allowed`) on a paid bill and on a
 * bill inside a payment order. A bill already pushed to the accounting software gets a reversal queued in sync
 * (accounting-sync.md, svc-sync's port).
 */
export const ArchiveBody = z.object({ reason: Words(500) }).strict();

export async function archiveBill(ctx: UseCaseContext, billId: string, body: z.infer<typeof ArchiveBody>) {
  const { session, pool } = partsOf(ctx);
  return inTransaction(pool, async (sql) => {
    const bill = await billInScope(sql, session, billId, true);
    if (bill.stage === "paid") throw new ApiFailure("not_allowed", "a paid bill is never archived");
    if (bill.stage === "archived") return { id: bill.id, stage: "archived", reason: body.reason };
    const orders = await sql<{ n: number }>(`SELECT count(*)::int AS n FROM payment_order WHERE bill_id = $1`, [bill.id]);
    if ((orders[0]?.n ?? 0) > 0) throw new ApiFailure("not_allowed", "this bill is inside a payment order: archive is refused");
    await sql(`UPDATE bill SET stage = 'archived' WHERE id = $1`, [bill.id]);
    const synced = await sql<{ n: number }>(`SELECT count(*)::int AS n FROM sync_item WHERE subject_type = 'bill' AND subject_id = $1`, [bill.id]);
    let reversal: string | null = null;
    if ((synced[0]?.n ?? 0) > 0) {
      const amount = { cents: Number(bill.total_cents ?? 0), currency: "EUR" as const };
      reversal = (await areaPort("sync").queue({ subjectType: "bill", subjectId: bill.id, entityId: bill.entity_id, writtenByArea: "bill-pay", operation: "reverse", accountingDate: ctx.ports.clock.today(), amount })).syncItemId;
    }
    return { id: bill.id, stage: "archived", reason: body.reason, reversalSyncItemId: reversal };
  });
}
