import { notFound } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { creationState, statusBeforeHold } from "../adapters/supplier-events.js";
import { getSupplierRow, updateSupplier } from "../adapters/supplier-store.js";
import { parseOr400 } from "../domain/basics.js";
import { statusAfterRelease } from "../domain/hold-status.js";
import { ReleaseBody } from "../domain/schemas.js";
import { inTransaction } from "./deps.js";
import type { Deps } from "./deps.js";
import { supplierView } from "./views.js";

/**
 * POST /v1/suppliers/{supplierId}/release (SUP-32): back to the status before the hold (vendors.md:343), read from
 * the LATEST `supplier.held` row and, for a supplier that was pending, its creation change since (domain/hold-status.ts).
 * A pending supplier held and released stays `pending` and is not paid; an inactive one stays `inactive`. When nothing
 * records the earlier status (a hold set outside this route) the request must name it, `status` active or inactive
 * (docs/CORE-SEAMS-V2.md, master 5376ecb2): without it the answer is `invalid` naming `status` and the supplier stays
 * held; it is never guessed. A named status is used only then. A supplier not on hold answers `conflict`.
 */
export async function releaseSupplier(d: Deps, supplierId: string, body: unknown): Promise<Record<string, unknown>> {
  const b = parseOr400(ReleaseBody, body);
  const { pool } = d.db;
  const { organisationId } = d.session;
  await inTransaction(pool, async (tx) => {
    const row = await getSupplierRow(tx, organisationId, supplierId, true);
    if (row === null) throw notFound();
    if (row.status !== "on_hold") throw new ApiFailure("conflict", "the supplier is not on hold");
    const status = statusAfterRelease(await statusBeforeHold(tx, organisationId, supplierId), await creationState(tx, organisationId, supplierId));
    const restored = status ?? b.status ?? null;
    if (restored === null) {
      throw new ApiFailure("invalid", "nothing records this supplier's status before its hold: name it to release", {
        fields: [{ path: "/status", problem: "required here: active or inactive" }],
      });
    }
    await updateSupplier(tx, organisationId, supplierId, { status: restored, held_by: null, held_at: null, hold_reason: null });
  });
  const after = await getSupplierRow(pool, organisationId, supplierId);
  if (after === null) throw notFound();
  return { id: supplierId, supplier: supplierView(after, d.session) };
}
