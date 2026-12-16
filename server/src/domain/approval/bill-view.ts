import { personRef } from "@tramp/contracts";
import type { BankAccount, Bill, Money, PaymentPreview, PersonRef } from "@tramp/contracts";

/**
 * Pure pieces of the bill screens (GET /v1/bills, GET /v1/bills/{billId}) that are not the chain itself.
 * No I/O: the bill use cases read the rows and call these.
 */

/** How a screen names a person: the contract's ONE helper (personRef), over the organisation's people. */
export function refsOf(people: ReadonlyArray<{ id: string; name: string }>): (personId: string) => PersonRef {
  const byId = new Map(people.map((p) => [p.id, p]));
  return (personId) => {
    const p = byId.get(personId);
    if (!p) throw new Error(`refsOf: person ${personId} is not a person of this organisation`);
    return personRef(p);
  };
}

/** 'BE12 3456 7890 2204' → 'BE12 •••• 2204' (contract MaskedIban). */
export function maskIban(iban: string): string {
  const compact = iban.replace(/\s+/g, "").toUpperCase();
  return `${compact.slice(0, 4)} •••• ${compact.slice(-4)}`;
}

export const BANK_NAMES: Record<BankAccount["bank"], string> = {
  belfius: "Belfius",
  bnp_paribas_fortis: "BNP Paribas Fortis",
  kbc: "KBC",
  ing: "ING",
  other: "Bank",
};

/** Stages from which the bill screen shows the Confirm payment preview. */
const PAYABLE: ReadonlySet<Bill["stage"]> = new Set(["to_pay", "paid"]);

/**
 * The Confirm payment preview: present from stage to_pay, paid from the entity's first bank account.
 * null before to_pay, and for an entity with no bank account (a copy without a bank feed has nothing to pay from).
 * `balance` = the account's balance now, null when the bank does not say.
 */
export function paymentPreviewOf(
  bill: Pick<Bill, "stage" | "total" | "iban" | "reference" | "number">,
  entity: { name: string; bankAccounts: readonly BankAccount[] },
  supplierName: string,
  balance: Money | null,
): PaymentPreview | null {
  const account = entity.bankAccounts[0];
  if (!PAYABLE.has(bill.stage) || account === undefined) return null;
  return {
    from: { entityName: entity.name, account: { label: account.label, maskedIban: maskIban(account.iban), bankName: BANK_NAMES[account.bank] } },
    to: { supplierName, iban: bill.iban },
    reference: bill.reference ?? bill.number,
    amount: bill.total,
    balanceAfter: balance === null ? null : { cents: balance.cents - bill.total.cents, currency: balance.currency },
  };
}

/** The file name and type of a stored bill file, from its key `<entityId>/<billId>/<file name>`. */
export function fileOfKey(fileKey: string): { fileName: string; contentType: string } {
  const fileName = fileKey.split("/").pop() ?? fileKey;
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  const contentType = ext === "pdf" ? "application/pdf" : ext === "png" ? "image/png" : ext === "jpg" || ext === "jpeg" ? "image/jpeg" : "application/octet-stream";
  return { fileName, contentType };
}

/** First day of a month and of the next one: [start, end) for a due-date filter. "2026-12" → 2026-12-01, 2027-01-01. */
export function monthRange(month: string): { start: string; end: string } {
  const [y, m] = month.split("-").map(Number);
  if (y === undefined || m === undefined) throw new Error(`monthRange: not a month ${month}`);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  return { start: `${month}-01`, end: `${next}-01` };
}

/** Bills still moving through the chain or the payment: always listed, whatever their due month. */
export const OPEN_STAGES: readonly Bill["stage"][] = ["to_check", "to_approve", "to_pay"];
