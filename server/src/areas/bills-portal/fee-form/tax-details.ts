/**
 * BILL-80: the tax details a beneficiary of form 281.50 needs. A person beneficiary is known by the national number,
 * a company by its enterprise number; both need an address. A supplier not on the form needs none.
 * Check: "A person beneficiary with no national number shows 'missing for 281.50'".
 */
export interface TaxDetails {
  kind: "person" | "company";
  taxBeneficiary: boolean;
  nationalNumber: string | null;
  enterpriseNumber: string | null;
  address: string | null;
}

export interface TaxDetailsCheck {
  missing: string[];
  /** The words the supplier screen shows, or null when nothing is missing. */
  label: string | null;
}

const blank = (v: string | null): boolean => v === null || v.trim() === "";

export function taxDetailsCheck(s: TaxDetails): TaxDetailsCheck {
  if (!s.taxBeneficiary) return { missing: [], label: null };
  const missing: string[] = [];
  if (s.kind === "person" && blank(s.nationalNumber)) missing.push("national number");
  if (s.kind === "company" && blank(s.enterpriseNumber)) missing.push("enterprise number");
  if (blank(s.address)) missing.push("address");
  return { missing, label: missing.length === 0 ? null : `${missing.join(", ")} missing for 281.50` };
}
