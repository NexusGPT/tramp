import { Iban } from "@tramp/contracts";

/** 'BE12 3456 7890 2204' → 'BE12345678902204'. Accounts are compared in this form only. */
export function compactIban(iban: string): string {
  return iban.replace(/\s+/g, "").toUpperCase();
}

/** 'BE12345678902204' → 'BE12 3456 7890 2204', the printed form tramp stores; null when it is not an IBAN (a BBAN, say). */
export function printedIban(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const compact = compactIban(raw);
  const printed = compact.replace(/(.{4})(?=.)/g, "$1 ");
  return Iban.safeParse(printed).success ? printed : null;
}

/**
 * A Belgian structured communication in the form tramp shows: '+++090/1122/33417+++'.
 * Accepts the 12 digits bare, with slashes, or with '+++' / '***' around them; anything else is null.
 */
export function structuredReference(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const digits = raw.replace(/[+*/\s]/g, "");
  if (!/^\d{12}$/.test(digits)) return null;
  return `+++${digits.slice(0, 3)}/${digits.slice(3, 7)}/${digits.slice(7)}+++`;
}
