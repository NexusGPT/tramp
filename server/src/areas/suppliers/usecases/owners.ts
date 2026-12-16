import { notFound } from "../../../core/index.js";
import type { Deps } from "./deps.js";

/**
 * The "own" half of `edit_own_supplier` (SUP-54): the caller must be an owner of the supplier, else not_found (the
 * same body as a missing supplier). Owners live in `supplier_owner` (a finance lead never reaches this check).
 */
export async function requireOwner(d: Deps, supplierId: string): Promise<void> {
  if (!(await owns(d, supplierId))) throw notFound();
}

/** True when the caller is an owner of this supplier of their organisation. */
export async function owns(d: Deps, supplierId: string): Promise<boolean> {
  const r = await d.db.pool.query(
    `SELECT 1 FROM supplier_owner WHERE supplier_id = $1 AND person_id = $2 AND organisation_id = $3`,
    [supplierId, d.session.personId, d.session.organisationId],
  );
  return (r.rowCount ?? 0) > 0;
}
