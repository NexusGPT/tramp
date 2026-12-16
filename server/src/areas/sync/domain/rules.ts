import { V2 } from "@tramp/contracts";

/**
 * The pure rules of the sync (docs/spec/accounting-sync.md sections 5 and 7). No I/O here: each rule is a function
 * a test can break and watch go red.
 */

/**
 * Decimal text of an amount in its currency's MINOR units, with integer arithmetic only, as many decimals as the
 * currency has (contracts CURRENCY_MINOR_UNITS): EUR 173140 → "1731.40", EUR 30 → "0.30", JPY 1000 → "1000" (the yen
 * has none), KWD 1500 → "1.500". A currency the contract does not know is refused, never guessed.
 */
export function decimalOf(minor: number, currency: string): string {
  if (!Number.isSafeInteger(minor)) throw new Error(`an amount must be whole minor units, got ${minor}`);
  const digits = (V2.CURRENCY_MINOR_UNITS as Record<string, number>)[currency];
  if (digits === undefined) throw new Error(`no minor units known for the currency ${currency}`);
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(minor);
  if (digits === 0) return `${sign}${abs}`;
  const unit = 10 ** digits;
  return `${sign}${Math.trunc(abs / unit)}.${String(abs % unit).padStart(digits, "0")}`;
}

/** "Never add two currencies": one total per currency, in its own cents (an export of USD and EUR rows has two). */
export function totalsByCurrency(rows: ReadonlyArray<{ amountCents: number; currency: string }>): Array<{ cents: number; currency: string }> {
  const by = new Map<string, number>();
  for (const r of rows) by.set(r.currency, (by.get(r.currency) ?? 0) + Math.abs(r.amountCents));
  return [...by.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([currency, cents]) => ({ cents, currency }));
}

/** The reference every entry carries, and the key the next run looks it up by (SYNC-04, SYNC-HR-01). */
export function referenceOf(subjectId: string): string {
  return `tramp ${subjectId}`;
}

/** One push of one subject to one connection: the sync_item's idempotency key ("A synced item is never sent twice"). */
export function idempotencyKeyOf(subjectType: string, subjectId: string, operation: string, connectionId: string): string {
  return `${subjectType}:${subjectId}:${operation}:${connectionId}`;
}

export const SUBJECT_KINDS = ["card_movement", "bank_movement", "bill", "bill_payment", "pay_back", "repayment", "card_settlement", "own_transfer", "intercompany"] as const;
export type SubjectKind = (typeof SUBJECT_KINDS)[number];

/** The named account a kind cannot sync without (SYNC-02: "refuses Sync for a kind whose required account is empty"). */
const REQUIRED_ACCOUNT: Partial<Record<SubjectKind, { key: string; word: string }>> = {
  card_movement: { key: "card", word: "card" },
  own_transfer: { key: "transfer", word: "transfer" },
  intercompany: { key: "intercompany", word: "intercompany" },
};

/** The skip reason of a kind whose required account is not set, or null when the kind can sync. */
export function missingAccountReason(kind: SubjectKind, accounts: Record<string, unknown> | null): string | null {
  const need = REQUIRED_ACCOUNT[kind];
  if (!need) return null;
  const value = accounts?.[need.key];
  return typeof value === "string" && value.length > 0 ? null : `Set the ${need.word} account`;
}

/** Item states that mean "the software has it, or a person said so": never sent again. */
export const SENT_STATES = ["synced", "marked_synced", "exported"] as const;

/** "A date in a closed period moves to the first day of the next open one." (section 7) */
export function accountingDateOf(date: string, lockDate: string | null): { accountingDate: string; movedFromDate: string | null } {
  if (lockDate === null || date > lockDate) return { accountingDate: date, movedFromDate: null };
  const next = new Date(`${lockDate}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return { accountingDate: next.toISOString().slice(0, 10), movedFromDate: date };
}

/** The software's id of an option: its external_ref without the "<provider>:" head ("odoo:6120" → "6120"). */
export function remoteRefOf(externalRef: string | null): string | null {
  if (externalRef === null || externalRef.length === 0) return null;
  const at = externalRef.indexOf(":");
  return at < 0 ? externalRef : externalRef.slice(at + 1);
}

/** The default settings of a kind with no stored row (section 7 defaults). */
export function defaultSetting(kind: SubjectKind): {
  subjectKind: SubjectKind;
  enabled: boolean;
  entryKind: "journal_entry";
  accounts: Record<string, string> | null;
  journalId: string | null;
  dateUsed: "booking";
  syncCurrency: string;
  sendFiles: boolean;
  nightly: boolean;
  billsOnApproval: boolean;
} {
  return { subjectKind: kind, enabled: true, entryKind: "journal_entry", accounts: null, journalId: null, dateUsed: "booking", syncCurrency: "EUR", sendFiles: true, nightly: false, billsOnApproval: false };
}
