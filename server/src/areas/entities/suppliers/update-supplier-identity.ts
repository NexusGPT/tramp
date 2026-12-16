import { dbOf, notFound, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { parseInput } from "../input.js";
import { IdentityFields, checkIdentity, identityById, storedValues } from "./identity-store.js";
import { SupplierIdentity } from "../records.js";

/** {identityId} is checked by areas/entities/scope.ts: the organisation's identity, else 404. */
/**
 * PATCH /v1/supplier-identities/{identityId} (updateSupplierIdentity). The version 1 rule "open bills restart approval
 * when an IBAN changes" needs bill.supplier_identity_id (5.6), which no table has yet: listed as a core seam.
 */
export async function updateSupplierIdentity(ctx: UseCaseContext, identityId: string, body: unknown): Promise<SupplierIdentity> {
  const f = parseInput(IdentityFields, body);
  const session = sessionOf(ctx);
  const pool = dbOf(ctx).pool;
  const current = await identityById(pool, session.organisationId, identityId);
  if (current === null) throw notFound();
  await checkIdentity(pool, session.organisationId, current.supplierId, f, identityId);
  const v = storedValues(f);
  const cols = Object.keys(v);
  if (cols.length > 0) {
    const sets = cols.map((c, i) => `${c} = $${i + 3}${c === "address" ? "::jsonb" : c === "ibans" ? "::text[]" : ""}`);
    await pool.query(`UPDATE supplier_identity SET ${sets.join(", ")} WHERE id = $1 AND organisation_id = $2`, [identityId, session.organisationId, ...cols.map((c) => v[c])]);
  }
  const stored = await identityById(pool, session.organisationId, identityId);
  if (stored === null) throw notFound();
  return stored;
}
