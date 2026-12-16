/**
 * The two checksums layer 1 of invoice reading trusts (mobile-app.md 4.4 I1b, 00-INVOICE-READING.md): an IBAN
 * counts only when its ISO 13616 check digits hold (mod 97 = 1), a Belgian structured reference only when its
 * last two digits are the first ten modulo 97 (a result of 0 is written 97). Pure: no I/O.
 */

/** The IBAN as letters and digits only, upper case ("BE71 0961 2345 6769" -> "BE71096123456769"). */
export function compactIban(text: string): string {
  return text.replace(/[\s.-]/g, "").toUpperCase();
}

/** ISO 13616: move the first four characters to the end, letters to 10..35, the number modulo 97 must be 1. */
export function ibanValid(text: string): boolean {
  const iban = compactIban(text);
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const moved = iban.slice(4) + iban.slice(0, 4);
  let rest = 0;
  for (const ch of moved) {
    const digits = /[A-Z]/.test(ch) ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of digits) rest = (rest * 10 + Number(d)) % 97;
  }
  return rest === 1;
}

/** The 12 digits of a Belgian structured reference ("+++090/9337/55493+++" -> "090933755493"), else null. */
export function structuredDigits(text: string): string | null {
  const digits = text.replace(/[+*/\s]/g, "");
  return /^[0-9]{12}$/.test(digits) ? digits : null;
}

/** A Belgian structured reference holds when the first ten digits modulo 97 (0 read as 97) equal the last two. */
export function structuredRefValid(text: string): boolean {
  const digits = structuredDigits(text);
  if (digits === null) return false;
  const mod = Number(BigInt(digits.slice(0, 10)) % 97n);
  return (mod === 0 ? 97 : mod) === Number(digits.slice(10));
}
