import { similar } from "../domain/matching/normalise.js";
import type { StoredMovementParts } from "./movement-parts.js";
import { structuredDigits } from "./movement-parts.js";

export type SharedField = "supplier" | "amount" | "reference" | "iban";

const compact = (s: string | null): string => (s ?? "").replace(/\s+/g, "").toUpperCase();
const words = (s: string | null): string => (s ?? "").trim().replace(/\s+/g, " ").toLowerCase();

/** The reference a movement carries: its structured digits, else its free text, else its reference. */
function referenceOf(m: StoredMovementParts): string {
  return m.structuredReference ?? structuredDigits(m.reference) ?? (words(m.freeText) || words(m.reference));
}

/**
 * The fields two payments share (duplicate.shared_fields, at least 2 of supplier, amount, reference, iban), in the
 * contract's order. Supplier = the same counterparty name, or names the matching rules call similar.
 */
export function sharedFields(first: StoredMovementParts, second: StoredMovementParts): SharedField[] {
  const out: SharedField[] = [];
  if (words(first.counterparty) === words(second.counterparty) || similar(first.counterparty, second.counterparty)) out.push("supplier");
  if (first.cents === second.cents) out.push("amount");
  const ref = referenceOf(first);
  if (ref.length > 0 && ref === referenceOf(second)) out.push("reference");
  if (compact(first.counterpartyIban).length > 0 && compact(first.counterpartyIban) === compact(second.counterpartyIban)) out.push("iban");
  return out;
}
