import { notFound } from "../../../core/index.js";
import { getSupplierRow } from "../adapters/supplier-store.js";
import type { Deps } from "./deps.js";

/**
 * GET /v1/suppliers/{supplierId}/owner-suggestions (SUP-16): the active people who added the supplier's bills in
 * the reader's entities, most bills first: the likely owners.
 */
export async function suggestOwners(d: Deps, supplierId: string): Promise<Record<string, unknown>> {
  const { pool } = d.db;
  const { organisationId, entityIds } = d.session;
  if ((await getSupplierRow(pool, organisationId, supplierId)) === null) throw notFound();
  const r = await pool.query<{ id: string; name: string; bills: string }>(
    `SELECT p.id, p.name, count(*) AS bills FROM bill b JOIN person p ON p.id = b.created_by
      WHERE b.supplier_id = $1 AND b.entity_id = ANY($2::text[]) AND p.organisation_id = $3 AND p.status = 'active'
      GROUP BY p.id, p.name ORDER BY count(*) DESC, p.name LIMIT 5`,
    [supplierId, entityIds, organisationId],
  );
  return { supplierId, suggestions: r.rows.map((x) => ({ personId: x.id, name: x.name, bills: Number(x.bills) })) };
}
