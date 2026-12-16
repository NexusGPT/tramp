/**
 * IBANs of supplier bank accounts (vendors.md SUP-11): one written form, the checksum, and the masked form shown
 * wherever an account is not yet approved.
 */

/** The IBAN without spaces, in capitals: the form every comparison uses. */
export function squashIban(iban: string): string {
  return iban.replace(/\s+/g, "").toUpperCase();
}

/** The IBAN in groups of four, as people read it: `BE34 0019 9471 8821`. */
export function formatIban(iban: string): string {
  return squashIban(iban).replace(/(.{4})/g, "$1 ").trim();
}

/**
 * The length of an IBAN in each SEPA country (the IBAN registry of ISO 13616). An IBAN of a country listed here must
 * have exactly this length; one of another country is checked by its shape and mod-97 only.
 */
export const IBAN_LENGTHS: Readonly<Record<string, number>> = {
  AD: 24, AT: 20, BE: 16, BG: 22, CH: 21, CY: 28, CZ: 24, DE: 22, DK: 18, EE: 20, ES: 24, FI: 18, FR: 27, GB: 22, GI: 23, GR: 27,
  HR: 21, HU: 28, IE: 22, IS: 26, IT: 27, LI: 21, LT: 20, LU: 20, LV: 21, MC: 27, MT: 31, NL: 18, NO: 15, PL: 28, PT: 25, RO: 24,
  SE: 24, SI: 19, SK: 24, SM: 27, VA: 22,
};

function mod97(digits: string): number {
  let rest = 0;
  for (const ch of digits) rest = (rest * 10 + Number(ch)) % 97;
  return rest;
}

/** The Belgian national check: the last two digits are the first ten modulo 97 (97 when that is 0). */
function belgianCheckHolds(bban: string): boolean {
  if (!/^[0-9]{12}$/.test(bban)) return false;
  const want = mod97(bban.slice(0, 10)) || 97;
  return Number(bban.slice(10)) === want;
}

/**
 * True when the IBAN holds (SUP-11): the shape (two letters, two check digits, 11 to 30 letters or digits), the
 * country's length (IBAN_LENGTHS: BE is 16 characters), the Belgian national check for BE, and the ISO 13616 check
 * (mod 97 of the rearranged number is 1).
 */
export function isValidIban(iban: string): boolean {
  const x = squashIban(iban);
  if (!/^[A-Z]{2}[0-9]{2}[0-9A-Z]{11,30}$/.test(x)) return false;
  const country = x.slice(0, 2);
  const length = IBAN_LENGTHS[country];
  if (length !== undefined && x.length !== length) return false;
  if (country === "BE" && !belgianCheckHolds(x.slice(4))) return false;
  return mod97((x.slice(4) + x.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55))) === 1;
}

/** The IBAN with only its country code and last four digits: `BE•• •••• •••• 8821`. */
export function maskIban(iban: string): string {
  const x = squashIban(iban);
  return `${x.slice(0, 2)}•• •••• •••• ${x.slice(-4)}`;
}

/** True when two IBANs are the same account, whatever their spaces and case. */
export function sameIban(a: string, b: string): boolean {
  return squashIban(a) === squashIban(b);
}
