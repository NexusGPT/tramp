/**
 * addPortalComment (bill-pay.md BILL-76): a supplier's comment on one of its own bills, stored as a `comment` with
 * author_kind `supplier`, subject_type `bill` and its portal person (never a `person`). A bill of another supplier answers 404, as a
 * missing bill would. The notice to the payer (BILL-76, P2) waits for the notices port: see the lane handoff.
 */
import { dbOf, notFound, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { newPortalId } from "../adapters/ids.js";
import { actingFor, supplierIdsOf } from "./portal-access.js";
import type { PortalAccess } from "./portal-access.js";
import { filePortalEvent } from "./portal-event.js";

export interface PortalComment {
  id: string;
  billId: string;
  text: string;
  at: string;
}

export async function addPortalComment(ctx: UseCaseContext, access: PortalAccess, billId: string, text: string): Promise<PortalComment> {
  const db = dbOf(ctx);
  const bill = (
    await db.pool.query<{ supplier_id: string; entity_id: string; organisation_id: string }>(
      `SELECT b.supplier_id, b.entity_id, e.organisation_id FROM bill b JOIN entity e ON e.id = b.entity_id WHERE b.id = $1 AND b.supplier_id = ANY ($2::text[])`,
      [billId, supplierIdsOf(access)],
    )
  ).rows[0];
  if (!bill) throw notFound();
  const acting = actingFor(access, bill.supplier_id);
  // a bill of this supplier on an entity of another organisation is not this supplier's to see
  if (bill.organisation_id !== acting.organisationId) throw notFound();
  const id = newPortalId("comment");
  const at = ctx.ports.clock.now();
  await withTransaction(db, async (tx) => {
    await tx.query(
      `INSERT INTO comment (id, organisation_id, entity_id, subject_type, subject_id, author_kind, author_id, portal_person_id, text, format, source, mentions, document_ids)
       VALUES ($1, $2, $3, 'bill', $4, 'supplier', NULL, $5, $6, 'plain', 'web', '{}', '{}')`,
      [id, acting.organisationId, bill.entity_id, billId, acting.portalPersonId, text],
    );
    await filePortalEvent(tx, db, { ...acting, action: "addPortalComment", recordId: id, subjectType: "comment", entityId: bill.entity_id, at, detail: { billId } });
  });
  return { id, billId, text, at };
}
