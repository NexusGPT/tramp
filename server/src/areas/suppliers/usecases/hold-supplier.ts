import { notFound } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { insertEvent, nextHoldSeq } from "../adapters/supplier-events.js";
import { getSupplierRow, updateSupplier } from "../adapters/supplier-store.js";
import { parseOr400 } from "../domain/basics.js";
import { HoldBody } from "../domain/schemas.js";
import { inTransaction } from "./deps.js";
import type { Deps } from "./deps.js";
import { supplierView } from "./views.js";

/**
 * POST /v1/suppliers/{supplierId}/hold (SUP-32): the supplier goes `on_hold` with who, when and why. While on hold,
 * every NEW payment order is refused (vendors.md section 7) by createPaymentOrder through isSupplierPayable
 * (payable.ts; svc-bills-pay owns createPaymentOrder). The status before the hold is kept, in the same transaction,
 * as a `supplier.held` event row: release returns to it (vendors.md:343). A supplier already on hold answers `conflict`.
 */
export async function holdSupplier(d: Deps, supplierId: string, body: unknown): Promise<Record<string, unknown>> {
  const b = parseOr400(HoldBody, body);
  const { pool } = d.db;
  const { organisationId, personId } = d.session;
  const now = d.ports.clock.now();
  await inTransaction(pool, async (tx) => {
    const row = await getSupplierRow(tx, organisationId, supplierId, true);
    if (row === null) throw notFound();
    if (row.status === "on_hold") throw new ApiFailure("conflict", "the supplier is already on hold");
    const statusBefore = typeof row.status === "string" ? row.status : "active";
    const seq = String(await nextHoldSeq(tx, organisationId, supplierId));
    await insertEvent(tx, { organisationId, personId, action: "supplier.held", recordId: supplierId, at: now, detail: { statusBefore, seq } });
    await updateSupplier(tx, organisationId, supplierId, { status: "on_hold", held_by: personId, held_at: now, hold_reason: b.reason });
  });
  const after = await getSupplierRow(pool, organisationId, supplierId);
  if (after === null) throw notFound();
  return { id: supplierId, supplier: supplierView(after, d.session) };
}
