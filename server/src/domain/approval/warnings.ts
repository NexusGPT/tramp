import type { Bill, BillWarning, Supplier } from "@tramp/contracts";

/** The bill fields the two warnings read. */
export type WarnedBill = Pick<Bill, "id" | "supplierId" | "number" | "total" | "iban" | "createdAt">;

/** An IBAN without spaces, upper case: "BE34 0019 9471 8821" and "be34001994718821" are the same account. */
export function compactIban(iban: string): string {
  return iban.replace(/\s+/g, "").toUpperCase();
}

export function sameIban(a: string, b: string): boolean {
  return compactIban(a) === compactIban(b);
}

/** A bill number as printed, compared without spaces and case: "INV 2026-01" = "inv2026-01". */
export function compactNumber(n: string): string {
  return n.replace(/\s+/g, "").toUpperCase();
}

/** new_bank_account: the bill's IBAN is not among the supplier's known accounts (an empty list included). */
export function isNewBankAccount(bill: Pick<Bill, "iban">, supplier: Pick<Supplier, "knownIbans">): boolean {
  const target = compactIban(bill.iban);
  return !supplier.knownIbans.some((known) => compactIban(known) === target);
}

/**
 * repeated_bill: an EARLIER bill of the same supplier with the same number and the same total.
 * Earlier = created before (instant, offset-aware), ties broken by id, so of two copies only the later one warns.
 */
export function isRepeatedBill(bill: WarnedBill, otherBills: readonly WarnedBill[]): boolean {
  const number = compactNumber(bill.number);
  return otherBills.some(
    (other) =>
      other.id !== bill.id &&
      other.supplierId === bill.supplierId &&
      compactNumber(other.number) === number &&
      other.total.cents === bill.total.cents &&
      other.total.currency === bill.total.currency &&
      isEarlier(other, bill),
  );
}

function isEarlier(a: WarnedBill, b: WarnedBill): boolean {
  const ta = Date.parse(a.createdAt);
  const tb = Date.parse(b.createdAt);
  if (ta !== tb) return ta < tb;
  return a.id < b.id;
}

/**
 * The warnings of a bill, in the contract's order (BillWarning). Computed at read, never stored:
 * `otherBills` are the organisation's bills of the same supplier (the caller's query).
 */
export function billWarnings(bill: WarnedBill, supplier: Pick<Supplier, "knownIbans">, otherBills: readonly WarnedBill[]): BillWarning[] {
  const out: BillWarning[] = [];
  if (isNewBankAccount(bill, supplier)) out.push("new_bank_account");
  if (isRepeatedBill(bill, otherBills)) out.push("repeated_bill");
  return out;
}

/** The warnings on screen at the tap equal the bill's warnings, as sets. */
export function sameWarnings(shown: readonly BillWarning[], current: readonly BillWarning[]): boolean {
  const a = new Set(shown);
  const b = new Set(current);
  if (a.size !== b.size) return false;
  for (const w of a) if (!b.has(w)) return false;
  return true;
}
