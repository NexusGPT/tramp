import { z } from "zod";
import { notFound } from "../../../core/index.js";
import { getSupplierRow } from "../adapters/supplier-store.js";
import { parseOr400 } from "../domain/basics.js";
import { inTransaction } from "./deps.js";
import type { Deps } from "./deps.js";

const PersonIds = z.array(z.string().regex(/^per_[0-9a-z]{6,40}$/)).max(10);
const Body = z.object({ personIds: PersonIds }).strict();

/**
 * PUT /v1/suppliers/{supplierId}/owners (SUP-16), right `manage_supplier_owners`: the supplier's owners become
 * exactly these people of the organisation (the core checked each personId), in `supplier_owner`.
 */
export async function setSupplierOwners(d: Deps, supplierId: string, body: unknown): Promise<Record<string, unknown>> {
  const b = parseOr400(Body, body);
  const { pool } = d.db;
  if ((await getSupplierRow(pool, d.session.organisationId, supplierId)) === null) throw notFound();
  await inTransaction(pool, async (tx) => {
    await tx.query(`DELETE FROM supplier_owner WHERE supplier_id = $1 AND organisation_id = $2`, [supplierId, d.session.organisationId]);
    for (const p of new Set(b.personIds)) await tx.query(`INSERT INTO supplier_owner (organisation_id, supplier_id, person_id) VALUES ($1, $2, $3)`, [d.session.organisationId, supplierId, p]);
  });
  return { id: supplierId, owners: [...new Set(b.personIds)] };
}

export { PersonIds };
