import { z } from "zod";
import { newId } from "../../../core/ids.js";
import { notFound } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { idOf } from "../input.js";
import { scanBillRow } from "../intake/scan.js";
import { inTransaction } from "../store.js";
import { billInScope, partsOf } from "./kit.js";

/**
 * POST /v1/bills/{billId}/documents/{documentId}/move (moveBillDocument): a file attached to the wrong bill moves to
 * another bill of the person's scope, or becomes a new draft (`makeBill`, origin `upload`, nothing read). A credit
 * (`makeCredit`) is a `supplier_credit` of svc-bills-pay: 501 naming it until that part lands.
 */
export const MoveDocumentBody = z.union([
  z.object({ targetBillId: idOf("bill") }).strict(),
  z.object({ makeBill: z.literal(true) }).strict(),
  z.object({ makeCredit: z.literal(true) }).strict(),
]);

export async function moveBillDocument(ctx: UseCaseContext, billId: string, documentId: string, body: z.infer<typeof MoveDocumentBody>) {
  if ("makeCredit" in body) throw new ApiFailure("not_built", "a supplier credit is svc-bills-pay's record (supplier_credit), not merged yet");
  const { session, pool } = partsOf(ctx);
  return inTransaction(pool, async (sql) => {
    const bill = await billInScope(sql, session, billId);
    const doc = (await sql<{ id: string; file_key: string; entity_id: string }>(`SELECT id, file_key, entity_id FROM document WHERE id = $1 AND bill_id = $2`, [documentId, bill.id]))[0];
    if (doc === undefined) throw notFound();
    let targetId: string;
    if ("targetBillId" in body) {
      const target = await billInScope(sql, session, body.targetBillId);
      if (target.id === bill.id) throw new ApiFailure("invalid", "the document is already on this bill", { fields: [{ path: "/body/targetBillId", problem: "same bill" }] });
      if (target.entity_id !== doc.entity_id) throw new ApiFailure("invalid", "a document moves only between bills of one entity", { fields: [{ path: "/body/targetBillId", problem: "other entity" }] });
      targetId = target.id;
    } else {
      targetId = newId("bill");
      await sql(
        `INSERT INTO bill (id, entity_id, supplier_id, file_key, source, origin, stage, created_by, created_at) VALUES ($1, $2, $3, $4, 'upload', 'upload', 'to_check', $5, $6::timestamptz)`,
        [targetId, bill.entity_id, bill.supplier_id, doc.file_key, session.personId, ctx.ports.clock.now()],
      );
    }
    await sql(`UPDATE document SET bill_id = $2 WHERE id = $1`, [doc.id, targetId]);
    await scanBillRow(sql, session.organisationId, targetId);
    return { id: targetId, documentId: doc.id, movedFrom: bill.id, made: !("targetBillId" in body) };
  });
}
