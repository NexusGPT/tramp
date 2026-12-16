import type { IsoDate } from "@tramp/contracts";
import type { MatchMovement, TransactionCode } from "../domain/matching/index.js";
import type { BankMovement } from "../ports/index.js";

/**
 * The movement parts the matching rules read apart (docs/CONTRACT.md "## Matching runs", "Movement parts"), and the
 * split rule for a bank that gives only one `reference` (domain-matching hand-back 2): a reference printed as a
 * Belgian structured reference (+++123/4567/89012+++, or its 12 digits alone) IS the structured reference; any
 * other reference is free text.
 */

/**
 * ISO 20022 bank-transaction codes (domain-family-subfamily) that mark a bank fee. Only the code the demo seed's
 * fees carry: no other code has been observed on a bank of this copy yet. A code missing here turns a fee into a
 * To do item, never into a wrong match.
 */
export const BANK_FEE_CODES: readonly string[] = ["PMNT-MDOP-CHRG"];

const PRINTED = /^\+{3}\s*(\d{3})\s*\/\s*(\d{4})\s*\/\s*(\d{5})\s*\+{3}$/;

/** The 12 digits of a structured reference, or null when the text is not one. */
export function structuredDigits(value: string | null | undefined): string | null {
  const text = (value ?? "").trim();
  if (/^\d{12}$/.test(text)) return text;
  const m = PRINTED.exec(text);
  return m ? `${m[1]}${m[2]}${m[3]}` : null;
}

export function transactionCodeOf(code: string | null): TransactionCode | null {
  const [domain, family, subFamily, extra] = (code ?? "").split("-");
  return domain && family && subFamily && extra === undefined ? { domain, family, subFamily } : null;
}

export const FEE_CODES: readonly TransactionCode[] = BANK_FEE_CODES.flatMap((c) => transactionCodeOf(c) ?? []);

const nonEmpty = (s: string | null | undefined): string | null => (s && s.trim().length > 0 ? s.trim() : null);

/** A movement row as the matching run reads it back from the database. */
export interface StoredMovementParts {
  id: string;
  entityId: string;
  day: IsoDate;
  direction: "out" | "in";
  cents: number;
  counterparty: string;
  counterpartyIban: string | null;
  reference: string | null;
  structuredReference: string | null;
  freeText: string | null;
  bankTransactionCode: string | null;
}

/** The rules' input: the stored parts first, else the split of `reference` (the contract's fallback). */
export function toMatchMovement(m: StoredMovementParts): MatchMovement {
  const split = structuredDigits(m.reference);
  return {
    id: m.id,
    entityId: m.entityId,
    date: m.day,
    direction: m.direction,
    amountCents: m.cents,
    counterpartyName: m.counterparty,
    counterpartyIban: m.counterpartyIban,
    structuredReference: m.structuredReference ?? split,
    freeText: m.freeText ?? (split === null ? nonEmpty(m.reference) : null),
    transactionCode: transactionCodeOf(m.bankTransactionCode),
  };
}

/** The columns of a new movement row, or why the bank's movement is left out. */
export type NewMovementRow = {
  date: IsoDate;
  time: string | null;
  direction: "out" | "in";
  cents: number;
  counterparty: string;
  counterpartyIban: string | null;
  reference: string | null;
  structuredReference: string | null;
  freeText: string | null;
  bankTransactionCode: string | null;
  executionDate: IsoDate | null;
  bankId: string;
};

export function newMovementRow(m: BankMovement, today: IsoDate): NewMovementRow | { skip: string } {
  if (m.amount.currency !== "EUR") return { skip: `currency ${m.amount.currency}: tramp books EUR only (C1)` };
  if (!Number.isSafeInteger(m.amount.cents) || m.amount.cents < 0) return { skip: `amount ${m.amount.cents} is not whole positive cents` };
  // A movement dated after today is not booked yet (seed hand-back 1: the fake feed holds 21 to 26 Nov).
  if (m.date > today) return { skip: `dated ${m.date}, after today ${today}` };
  const split = structuredDigits(m.reference);
  const structured = structuredDigits(m.structuredReference) ?? split;
  return {
    date: m.date,
    time: m.time !== null && /^([01]\d|2[0-3]):[0-5]\d/.test(m.time) ? m.time.slice(0, 5) : null,
    direction: m.direction,
    cents: m.amount.cents,
    counterparty: nonEmpty(m.counterparty) ?? nonEmpty(m.counterpartyIban) ?? "unknown",
    counterpartyIban: nonEmpty(m.counterpartyIban),
    reference: nonEmpty(m.reference),
    structuredReference: structured,
    freeText: nonEmpty(m.freeText) ?? (split === null ? nonEmpty(m.reference) : null),
    bankTransactionCode: nonEmpty(m.bankTransactionCode),
    executionDate: m.executionDate ?? null,
    bankId: m.bankId,
  };
}
