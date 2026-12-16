import { dbOf, notFound, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { idWith, parseInput } from "../input.js";
import { IdentityFields, checkIdentity, identityById, storedValues } from "./identity-store.js";
import { SupplierIdentity } from "../records.js";

/** POST /v1/suppliers/{supplierId}/identities (addSupplierIdentity): 400 for a VAT number or IBAN of the wrong shape. */
export async function addSupplierIdentity(ctx: UseCaseContext, supplierId: string, body: unknown): Promise<SupplierIdentity> {
  const f = parseInput(IdentityFields, body);
  const session = sessionOf(ctx);
  const pool = dbOf(ctx).pool;
  await checkIdentity(pool, session.organisationId, supplierId, f, null);
  const v = storedValues(f);
  const id = idWith("sid");
  await pool.query(
    `INSERT INTO supplier_identity (id, organisation_id, supplier_id, legal_name, country, vat_number, address, ibans) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::text[])`,
    [id, session.organisationId, supplierId, v.legal_name ?? null, v.country ?? null, v.vat_number ?? null, v.address ?? null, v.ibans ?? null],
  );
  const stored = await identityById(pool, session.organisationId, id);
  if (stored === null) throw notFound();
  return stored;
}
