/**
 * The three checks every read proposal gets, from either reader layer (bill-pay.md section 7 "The reader of BILL-11"):
 * the IBAN checksum, the Belgian structured-reference checksum, and the lines plus VAT equal to the total, to the cent.
 */

/** ISO 13616 mod-97: move the first four characters to the end, letters to 10..35, the number mod 97 must be 1. */
export function ibanValid(iban: string): boolean {
  const s = iban.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return false;
  const moved = `${s.slice(4)}${s.slice(0, 4)}`;
  let rest = 0;
  for (const c of moved) {
    const digits = c >= "A" && c <= "Z" ? String(c.charCodeAt(0) - 55) : c;
    for (const d of digits) rest = (rest * 10 + Number(d)) % 97;
  }
  return rest === 1;
}

/** The 12 digits of a Belgian structured reference (+++123/4567/89012+++), or null when it is not one. */
export function structuredDigits(reference: string): string | null {
  const t = reference.trim();
  const framed = /^[+*]{3}\s*(\d{3})\s*\/\s*(\d{4})\s*\/\s*(\d{5})\s*[+*]{3}$/.exec(t);
  if (framed !== null) return `${framed[1]}${framed[2]}${framed[3]}`;
  return /^\d{12}$/.test(t) ? t : null;
}

/** The first 10 digits mod 97 (97 when 0) equal the last two. A free-text reference is not checked (true). */
export function structuredReferenceValid(reference: string): boolean {
  const digits = structuredDigits(reference);
  if (digits === null) return !/^[+*]{3}/.test(reference.trim());
  const rest = Number(BigInt(digits.slice(0, 10)) % 97n);
  return (rest === 0 ? 97 : rest) === Number(digits.slice(10));
}

/** Lines plus VAT equal the total to the cent; with no lines there is nothing to compare (true). */
export function totalsAgree(lineCents: readonly number[], vatCents: number | null, totalCents: number | null): boolean {
  if (lineCents.length === 0 || totalCents === null) return true;
  return lineCents.reduce((s, c) => s + c, 0) + (vatCents ?? 0) === totalCents;
}
