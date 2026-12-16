import { z } from "zod";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { Words } from "../input.js";
import { inTransaction, newV2Id } from "../store.js";
import { billInScope, partsOf } from "./kit.js";

/**
 * PUT and DELETE /v1/bills/{billId}/links/{otherBillId} (linkBill, unlinkBill): `bill_link` (bill-pay.md:407), two
 * bills of the same organisation with a label each way ("credit for" / "credited by"). The other bill must be in the
 * person's scope (another organisation's bill is `not_found`). Linking again changes the labels.
 */
export const LinkBody = z.object({ label: Words(100), reverseLabel: Words(100) }).strict();

export async function linkBill(ctx: UseCaseContext, billId: string, otherBillId: string, body: z.infer<typeof LinkBody>) {
  const { session, pool } = partsOf(ctx);
  if (billId === otherBillId) throw new ApiFailure("invalid", "a bill is not linked to itself", { fields: [{ path: "/params/otherBillId", problem: "same bill" }] });
  return inTransaction(pool, async (sql) => {
    const bill = await billInScope(sql, session, billId);
    const other = await billInScope(sql, session, otherBillId);
    await sql(`DELETE FROM bill_link WHERE organisation_id = $1 AND ((bill_id = $2 AND other_bill_id = $3) OR (bill_id = $3 AND other_bill_id = $2))`, [session.organisationId, bill.id, other.id]);
    const id = newV2Id("blk");
    await sql(`INSERT INTO bill_link (id, organisation_id, bill_id, other_bill_id, label, reverse_label) VALUES ($1, $2, $3, $4, $5, $6)`, [id, session.organisationId, bill.id, other.id, body.label, body.reverseLabel]);
    return { id, billId: bill.id, otherBillId: other.id, label: body.label, reverseLabel: body.reverseLabel };
  });
}

export async function unlinkBill(ctx: UseCaseContext, billId: string, otherBillId: string) {
  const { session, sql } = partsOf(ctx);
  const bill = await billInScope(sql, session, billId);
  const other = await billInScope(sql, session, otherBillId);
  const removed = await sql<{ id: string }>(
    `DELETE FROM bill_link WHERE organisation_id = $1 AND ((bill_id = $2 AND other_bill_id = $3) OR (bill_id = $3 AND other_bill_id = $2)) RETURNING id`,
    [session.organisationId, bill.id, other.id],
  );
  if (removed.length === 0) throw new ApiFailure("not_found", "no such record");
  return { id: removed[0]?.id, billId: bill.id, otherBillId: other.id, removed: true };
}
