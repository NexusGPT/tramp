/**
 * The VAT number check of an entity or a supplier identity (multi-entity.md ENT-02). Every number starts with its
 * country's two letters. A Belgian one is BE and 10 digits whose last two are 97 minus (the first 8 modulo 97).
 * Other countries: the shape only. Returns the problem in words, or null when the number passes.
 */
export function vatNumberProblem(raw: string): string | null {
  const v = raw.replace(/[\s.\-]/g, "").toUpperCase();
  if (!/^[A-Z]{2}[0-9A-Z]{2,16}$/.test(v)) return "a VAT number starts with its country's two letters, then 2 to 16 letters or digits";
  if (!v.startsWith("BE")) return null;
  const digits = v.slice(2);
  if (!/^[01][0-9]{9}$/.test(digits)) return "a Belgian VAT number is BE followed by 10 digits, the first 0 or 1";
  const base = Number(digits.slice(0, 8));
  const check = Number(digits.slice(8));
  return 97 - (base % 97) === check ? null : "the check number of this Belgian VAT number is wrong";
}

/** The number as stored: no spaces, dots or dashes, upper case. */
export function plainVatNumber(raw: string): string {
  return raw.replace(/[\s.\-]/g, "").toUpperCase();
}
