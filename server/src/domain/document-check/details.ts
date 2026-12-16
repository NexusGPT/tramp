import type { IsoDate, Money, ReadMoney } from "@tramp/contracts";
import { referenceKey, referenceWords, structuredDigits, supplierKey } from "./normalise.js";
import { paymentInWindow } from "./window.js";

/**
 * One test per detail (PRD R-009, docs/CONSTANTS.md C34). Each answers equal or not; a value missing on
 * either side is never equal. Reused from prototype/matching/match.js: the exact amount, the date window,
 * the structured reference and the invoice number in the free text.
 */

/**
 * Exact cents and currency: one cent off differs (C34). A total read in another currency than the payment's is equal
 * ONLY to the bank's original amount of the movement, in that same currency, to the minor unit (multi-entity.md rule
 * 8, ENT-23). A converted amount is never called equal: with no original amount, a foreign total differs.
 */
export function totalEqual(onDocument: ReadMoney | null, onPayment: Money, originalAmount: ReadMoney | null = null): boolean {
  if (onDocument === null) return false;
  if (onDocument.currency === onPayment.currency) return onDocument.cents === onPayment.cents;
  return originalAmount !== null && originalAmount.currency === onDocument.currency && originalAmount.cents === onDocument.cents;
}

/** The payment date lies inside the window around the document date (C27, C28). */
export function dateEqual(onDocument: IsoDate | null, paidOn: IsoDate): boolean {
  return onDocument !== null && paymentInWindow(paidOn, onDocument);
}

/** The document's supplier names the payee: the known supplier's name or the counterparty the bank reports. */
export function supplierEqual(onDocument: string | null, payeeNames: readonly string[]): boolean {
  if (onDocument === null) return false;
  const key = supplierKey(onDocument);
  return key.length > 0 && payeeNames.some((name) => supplierKey(name) === key);
}

/**
 * The document's reference is the payment's reference.
 * - Both are Belgian structured references: their 12 digits decide, nothing else (prototype `refDiffers`).
 * - Otherwise: the same letters and digits, or the document's reference is one whole word of the payment's
 *   free text ("Facture GN-0937" carries GN-0937; "GN-0937-2" does not).
 * - The invoice number stands in for a STRUCTURED document reference only, when the payer wrote free text
 *   instead (prototype signal "invoice number in the free text"). A plain document reference that differs
 *   from the payment's is never rescued by the invoice number.
 */
export function referenceEqual(onDocument: string | null, invoiceNumber: string | null, onPayment: string | null): boolean {
  if (onDocument === null || onPayment === null) return false;
  const docDigits = structuredDigits(onDocument);
  const payDigits = structuredDigits(onPayment);
  if (docDigits !== null && payDigits !== null) return docDigits === payDigits;
  const words = referenceWords(onPayment);
  if (docDigits !== null) {
    const numberKey = invoiceNumber === null ? "" : referenceKey(invoiceNumber);
    return words.includes(docDigits) || (numberKey.length > 0 && words.includes(numberKey));
  }
  const docKey = referenceKey(onDocument);
  if (docKey.length === 0) return false;
  return docKey === referenceKey(onPayment) || words.includes(docKey);
}
