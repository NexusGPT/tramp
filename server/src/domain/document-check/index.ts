import type { DocumentCheck, Movement, ReadMoney, ReadValues } from "@tramp/contracts";
import { dateEqual, referenceEqual, supplierEqual, totalEqual } from "./details.js";

export { WINDOW_DAYS_AFTER, WINDOW_DAYS_BEFORE, daysBetween, paymentInWindow } from "./window.js";
export { MAX_ACCEPTED_DIFFERENCES, NEVER_ACCEPTED, canAcceptDifferences, candidateTotalEqual, matchRefusals } from "./acceptance.js";
export type { MatchRefusal } from "./acceptance.js";

/**
 * The payment side of the check: the bank movement, the supplier's name when tramp knows the supplier, and the bank's
 * original amount when the payment left in another currency (movement.original_amount, multi-entity.md 5.6).
 */
export interface PaymentToCheck {
  movement: Pick<Movement, "amount" | "date" | "reference" | "counterparty">;
  supplierName: string | null;
  originalAmount?: ReadMoney | null;
}

type Detail = DocumentCheck["differs"][number];
/** Fixed order of the four details, the order of the contract's `details` object. */
const DETAILS: readonly Detail[] = ["supplier", "total", "date", "reference"];

/**
 * The four-detail check of a document against its payment (PRD R-009; every detail must match).
 * Pure: no I/O, no clock. `read` is what the reading connector read; null while it has not answered.
 * - match: all four details equal.
 * - differs: at least one detail is different or missing on the document; `differs` names each, in order.
 * - unreadable: nothing was read (`read` null, or none of the four details read). The person confirms by hand.
 * The document's reference is its read reference, else its invoice number (both are printed as "reference").
 */
export function checkDocument(payment: PaymentToCheck, read: ReadValues | null): DocumentCheck {
  const { movement, supplierName } = payment;
  const docReference = read === null ? null : (read.reference ?? read.invoiceNumber);
  const payeeNames = supplierName === null ? [movement.counterparty] : [supplierName, movement.counterparty];

  const details: DocumentCheck["details"] = {
    supplier: {
      onDocument: read?.supplier ?? null,
      onPayment: supplierName ?? movement.counterparty,
      equal: supplierEqual(read?.supplier ?? null, payeeNames),
    },
    total: {
      onDocument: read?.total ?? null,
      onPayment: movement.amount,
      equal: totalEqual(read?.total ?? null, movement.amount, payment.originalAmount ?? null),
    },
    date: {
      onDocument: read?.date ?? null,
      onPayment: movement.date,
      equal: dateEqual(read?.date ?? null, movement.date),
    },
    reference: {
      onDocument: docReference,
      onPayment: movement.reference,
      equal: referenceEqual(docReference, read?.invoiceNumber ?? null, movement.reference),
    },
  };

  const differs = DETAILS.filter((d) => !details[d].equal);
  const nothingRead = DETAILS.every((d) => details[d].onDocument === null);
  const verdict: DocumentCheck["verdict"] = nothingRead ? "unreadable" : differs.length === 0 ? "match" : "differs";
  return { verdict, equalCount: DETAILS.length - differs.length, differs, details };
}
