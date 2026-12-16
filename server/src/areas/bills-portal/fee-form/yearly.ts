/**
 * BILL-81: the year's paid fees summed per beneficiary. Check: "Cobalt's 2026 file lists each beneficiary once with
 * its total". Amounts are whole cents of EUR (form 281.50 is in euros); a payment in another currency is refused,
 * never converted here. FEE_FORM_MIN_AMOUNT is "to be checked" (bill-pay.md constants), so no floor is applied.
 */
import { FEE_FORM_KINDS } from "./kinds.js";
import type { FeeFormKind } from "./kinds.js";

export interface EuroMoney {
  cents: number;
  currency: "EUR";
}

export interface FeePayment {
  supplierId: string;
  /** ISO date the payment left the bank. */
  paidOn: string;
  amount: { cents: number; currency: string };
  kind: FeeFormKind;
}

export interface FeeFormBeneficiary {
  supplierId: string;
  amounts: Partial<Record<FeeFormKind, EuroMoney>>;
  total: EuroMoney;
}

/** One line per beneficiary paid in `year`, sorted by supplier id; each kind's amount and the total. */
export function feeFormBeneficiaries(payments: readonly FeePayment[], year: number): FeeFormBeneficiary[] {
  const bySupplier = new Map<string, Map<FeeFormKind, number>>();
  for (const p of payments) {
    if (!p.paidOn.startsWith(`${year}-`)) continue;
    if (p.amount.currency !== "EUR") throw new Error(`payment of ${p.supplierId} on ${p.paidOn} is in ${p.amount.currency}; form 281.50 counts EUR only`);
    const kinds = bySupplier.get(p.supplierId) ?? new Map<FeeFormKind, number>();
    kinds.set(p.kind, (kinds.get(p.kind) ?? 0) + p.amount.cents);
    bySupplier.set(p.supplierId, kinds);
  }
  return [...bySupplier.keys()].sort().map((supplierId) => {
    const kinds = bySupplier.get(supplierId) ?? new Map<FeeFormKind, number>();
    const amounts: Partial<Record<FeeFormKind, EuroMoney>> = {};
    let total = 0;
    for (const kind of FEE_FORM_KINDS) {
      const cents = kinds.get(kind);
      if (cents === undefined) continue;
      amounts[kind] = { cents, currency: "EUR" };
      total += cents;
    }
    return { supplierId, amounts, total: { cents: total, currency: "EUR" } };
  });
}
