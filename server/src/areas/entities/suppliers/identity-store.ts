import { Iban, V2 } from "@tramp/contracts";
import type pg from "pg";
import { z } from "zod";
import { ApiFailure } from "../../../ports/index.js";
import { plainVatNumber, vatNumberProblem } from "../domain/vat-number.js";
import { invalidField } from "../input.js";
import { SupplierIdentity } from "../records.js";

type Db = Pick<pg.Pool, "query"> | pg.PoolClient;

/** The 5.8 fields a person writes; "three nulls": a nullable field is cleared with null. */
export const IdentityFields = z
  .object({
    legalName: z.string().trim().min(1).max(160).nullable().optional(),
    country: z.string().regex(/^[A-Z]{2}$/, "ISO 3166 alpha-2, e.g. NL").nullable().optional(),
    vatNumber: z.string().trim().max(40).nullable().optional(),
    address: z.object({ street: z.string().min(1), postcode: z.string().min(1), city: z.string().min(1) }).strict().nullable().optional(),
    ibans: z.array(Iban).max(20).nullable().optional(),
  })
  .strict();
export type IdentityFields = z.infer<typeof IdentityFields>;

const SELECT = `SELECT id, organisation_id, supplier_id, legal_name, country, vat_number, address, ibans FROM supplier_identity`;

function toIdentity(row: Record<string, unknown>): SupplierIdentity {
  return SupplierIdentity.parse({
    id: row.id, organisationId: row.organisation_id, supplierId: row.supplier_id, legalName: row.legal_name ?? null,
    country: row.country ?? null, vatNumber: row.vat_number ?? null, address: row.address ?? null, ibans: row.ibans ?? null,
  });
}

export async function identitiesOf(db: Db, organisationId: string, supplierId: string): Promise<SupplierIdentity[]> {
  const r = await db.query(`${SELECT} WHERE organisation_id = $1 AND supplier_id = $2 ORDER BY id`, [organisationId, supplierId]);
  return r.rows.map(toIdentity);
}

export async function identityById(db: Db, organisationId: string, id: string): Promise<SupplierIdentity | null> {
  const r = await db.query(`${SELECT} WHERE organisation_id = $1 AND id = $2`, [organisationId, id]);
  return r.rows[0] === undefined ? null : toIdentity(r.rows[0]);
}

/** The VAT number's check (ENT-02's rule), then 409 when another supplier of the organisation already carries it. */
export async function checkIdentity(db: Db, organisationId: string, supplierId: string, f: IdentityFields, selfId: string | null): Promise<void> {
  if (!f.vatNumber) return;
  const problem = vatNumberProblem(f.vatNumber);
  if (problem !== null) throw invalidField("vatNumber", problem);
  const r = await db.query<{ supplier_id: string }>(
    `SELECT supplier_id FROM supplier_identity WHERE organisation_id = $1 AND vat_number = $2 AND supplier_id <> $3 AND id <> coalesce($4, '') LIMIT 1`,
    [organisationId, plainVatNumber(f.vatNumber), supplierId, selfId],
  );
  if (r.rowCount !== 0) throw new ApiFailure("conflict", `the VAT number ${plainVatNumber(f.vatNumber)} is already another supplier's (${r.rows[0]!.supplier_id})`);
}

/** The stored value of each given field. */
export function storedValues(f: IdentityFields): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (f.legalName !== undefined) out.legal_name = f.legalName;
  if (f.country !== undefined) out.country = f.country;
  if (f.vatNumber !== undefined) out.vat_number = f.vatNumber === null ? null : plainVatNumber(f.vatNumber);
  if (f.address !== undefined) out.address = f.address === null ? null : JSON.stringify(f.address);
  if (f.ibans !== undefined) out.ibans = f.ibans;
  return out;
}
