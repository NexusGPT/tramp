/**
 * The "Create supplier" form of a bill whose supplier is unknown (vendors.md SUP-13): prefilled from the bill's read
 * values, so that adding a bill from "Nouveau Fournisseur SRL" offers the supplier with its VAT number. Only values
 * the reader found are set; an IBAN is offered as an account (a pending change once created, SUP-11).
 */
export function supplierPrefill(read: { supplier: string | null; vatNumber: string | null; iban: string | null; email: string | null }): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (read.supplier) out.name = read.supplier.trim();
  if (read.vatNumber) out.vatNumber = read.vatNumber.replace(/[\s.]/g, "").toUpperCase();
  if (read.email) out.email = read.email.trim().toLowerCase();
  if (read.iban) out.accounts = [{ iban: read.iban }];
  return out;
}
