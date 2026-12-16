import { notFound } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { deleteSupplierRow, getSupplierRow, supplierUses } from "../adapters/supplier-store.js";
import type { Deps } from "./deps.js";
import { inTransaction } from "./deps.js";

/**
 * DELETE /v1/suppliers/{supplierId}: removes a supplier that nothing points at (no bill, contract, change or form),
 * with its contacts, accounts and duplicates. A supplier with records answers `conflict` naming how many: it is set
 * inactive instead (SUP-19), so no bill ever loses its supplier.
 */
export async function deleteSupplier(d: Deps, supplierId: string): Promise<Record<string, unknown>> {
  const { pool } = d.db;
  const { organisationId } = d.session;
  if ((await getSupplierRow(pool, organisationId, supplierId)) === null) throw notFound();
  const uses = await supplierUses(pool, supplierId);
  if (uses > 0) throw new ApiFailure("conflict", `the supplier has ${uses} records (bills, contracts, changes or forms): set it inactive instead`);
  const gone = await inTransaction(pool, (tx) => deleteSupplierRow(tx, organisationId, supplierId));
  if (!gone) throw notFound();
  return { id: supplierId, deleted: true };
}
