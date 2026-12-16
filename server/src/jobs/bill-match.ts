import { paymentInWindow } from "@tramp/contracts";
import type { IsoDate, ReadValues } from "@tramp/contracts";
import { textHas } from "../domain/matching/normalise.js";
import { structuredDigits } from "./movement-parts.js";

/** A bill waiting to be paid, as mark-bill-paid reads it. */
export interface PayableBill {
  id: string;
  supplier: string;
  number: string;
  cents: number;
  vatCents: number | null;
  issuedOn: IsoDate | null;
  dueOn: IsoDate;
  createdOn: IsoDate;
  iban: string;
  reference: string | null;
  fileKey: string;
  source: "photo" | "mailbox" | "upload";
}

/** The movement facts the pairing reads. */
export interface PayingMovement {
  day: IsoDate;
  direction: "out" | "in";
  cents: number;
  counterpartyIban: string | null;
  reference: string | null;
  structuredReference: string | null;
  freeText: string | null;
}

const compact = (s: string | null): string => (s ?? "").replace(/\s+/g, "").toUpperCase();

/** The bill's own date for the window: its issue date, else the day it entered tramp (a payment never precedes it). */
export const billDate = (b: PayableBill): IsoDate => b.issuedOn ?? b.createdOn;

/**
 * R-015 "the same pairing as R-004": an outgoing movement pays a bill when the amounts are equal, the payment lies in
 * the date window, and one of the rules' sure signals holds: equal structured reference, the bill number (or its
 * printed reference) in the movement's text, or the counterparty IBAN equal to the bill's.
 */
export function paysBill(m: PayingMovement, b: PayableBill): boolean {
  if (m.direction !== "out" || m.cents !== b.cents || !paymentInWindow(m.day, billDate(b))) return false;
  const movementRef = m.structuredReference ?? structuredDigits(m.reference);
  const billRef = structuredDigits(b.reference);
  if (movementRef !== null && billRef !== null) return movementRef === billRef; // both structured: every detail must match
  const text = [m.freeText, m.reference].filter((t): t is string => t !== null).join(" ");
  if (textHas(text, b.number) || (b.reference !== null && billRef === null && textHas(text, b.reference))) return true;
  return compact(m.counterpartyIban).length > 0 && compact(m.counterpartyIban) === compact(b.iban);
}

const CONTENT_TYPES: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png" };

/** The document a paid bill becomes, so the matching run pairs its movement and sees a second payment of it. */
export function billDocument(b: PayableBill): { fileName: string; contentType: string; read: ReadValues } {
  const fileName = b.fileKey.split("/").at(-1) ?? b.fileKey;
  const extension = fileName.split(".").at(-1)?.toLowerCase() ?? "";
  return {
    fileName,
    contentType: CONTENT_TYPES[extension] ?? "application/octet-stream",
    read: {
      supplier: b.supplier,
      invoiceNumber: b.number,
      total: { cents: b.cents, currency: "EUR" },
      vat: b.vatCents === null ? null : { cents: b.vatCents, currency: "EUR" },
      date: billDate(b),
      dueOn: b.dueOn,
      reference: b.reference,
      iban: b.iban,
      // the values of a bill people checked and approved, not a reader's guess
      confidence: { supplier: 1, total: 1, date: 1, reference: b.reference === null ? 0 : 1 },
    },
  };
}
