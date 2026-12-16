/**
 * BILL-80 on the stored supplier: the 281.50 tax details check of one supplier of an organisation, read from the
 * supplier columns of migration 0004 (kind, tax_beneficiary, national_number, enterprise_number, address). The fee
 * form routes (svc-bills-intake, svc-bills-pay) call it; who may see the national number stays theirs to decide
 * (HR-BILL-10): this answer names what is missing, never the number. A supplier of another organisation answers 404.
 * An address counts as present when it holds at least one non-empty text value.
 */
import { notFound } from "../../../core/index.js";
import type { CoreDatabase } from "../../../core/index.js";
import { taxDetailsCheck } from "../fee-form/tax-details.js";
import type { TaxDetailsCheck } from "../fee-form/tax-details.js";

const filled = (address: unknown): boolean =>
  typeof address === "object" && address !== null && Object.values(address as Record<string, unknown>).some((v) => typeof v === "string" && v.trim() !== "");

export async function taxDetailsOf(db: CoreDatabase, organisationId: string, supplierId: string): Promise<TaxDetailsCheck> {
  const row = (
    await db.pool.query<{ kind: "person" | "company"; tax_beneficiary: boolean; national_number: string | null; enterprise_number: string | null; address: unknown }>(
      `SELECT kind, tax_beneficiary, national_number, enterprise_number, address FROM supplier WHERE id = $1 AND organisation_id = $2`,
      [supplierId, organisationId],
    )
  ).rows[0];
  if (!row) throw notFound();
  return taxDetailsCheck({
    kind: row.kind,
    taxBeneficiary: row.tax_beneficiary,
    nationalNumber: row.national_number,
    enterpriseNumber: row.enterprise_number,
    address: filled(row.address) ? "on file" : null,
  });
}
