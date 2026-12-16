import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { identitiesOf } from "./identity-store.js";
import { SupplierIdentity } from "../records.js";

/**
 * The legal identities of one supplier (5.8, ENT-09: a supplier billing two entities under two legal names or VAT
 * numbers stays one supplier). The core has checked that {supplierId} is the caller's organisation's.
 */
/** GET /v1/suppliers/{supplierId}/identities (listSupplierIdentities). */
export async function listSupplierIdentities(ctx: UseCaseContext, supplierId: string): Promise<{ identities: SupplierIdentity[] }> {
  const session = sessionOf(ctx);
  return { identities: await identitiesOf(dbOf(ctx).pool, session.organisationId, supplierId) };
}
