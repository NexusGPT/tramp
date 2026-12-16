/**
 * BILL-81: the 281.50 file a customer uploads (bill-pay.md: "tramp writes the file for the customer to upload"; the
 * official format is unproven, so this is a plain semicolon file, one line per beneficiary, amounts in euros with a
 * dot). A beneficiary with no name or tax id stops the file: a form with a hole is never written.
 */
import { FEE_FORM_KINDS } from "./kinds.js";
import type { FeeFormBeneficiary } from "./yearly.js";

export interface BeneficiaryIdentity {
  name: string;
  taxId: string | null;
}

const euros = (cents: number): string => `${Math.trunc(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
const cell = (v: string): string => v.replace(/[;\r\n]+/g, " ").trim();

export function feeFormFile(year: number, lines: readonly FeeFormBeneficiary[], who: Readonly<Record<string, BeneficiaryIdentity>>): string {
  const holes = lines.filter((l) => !who[l.supplierId]?.name.trim() || !who[l.supplierId]?.taxId?.trim()).map((l) => l.supplierId);
  if (holes.length > 0) throw new Error(`no name or tax id for ${holes.join(", ")}: fill the tax details before writing the file`);
  const header = ["year", "beneficiary", "tax_id", ...FEE_FORM_KINDS, "total"].join(";");
  const rows = lines.map((l) => {
    const id = who[l.supplierId]!;
    const amounts = FEE_FORM_KINDS.map((k) => euros(l.amounts[k]?.cents ?? 0));
    return [String(year), cell(id.name), cell(id.taxId ?? ""), ...amounts, euros(l.total.cents)].join(";");
  });
  return `${[header, ...rows].join("\n")}\n`;
}
