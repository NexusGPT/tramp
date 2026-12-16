/**
 * Whether an IBAN can be a real account: the full check the suppliers part uses (vendors.md SUP-11; the same rule as
 * svc-suppliers' areas/suppliers/domain/iban.ts, which is not on master yet: one shared helper once both merge). The
 * demo data's IBANs fail it on purpose (contracts/src/primitives.ts ibanChecksumOk: invented data never names a real
 * account), so a paying account must be a real one.
 */

/** The length of an IBAN in each SEPA country (the IBAN registry of ISO 13616). */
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

/** The shape, the country's length, the Belgian national check for BE, and ISO 13616 mod 97 (the rest must be 1). */
export function isValidIban(iban: string): boolean {
  const x = iban.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{2}[0-9]{2}[0-9A-Z]{11,30}$/.test(x)) return false;
  const country = x.slice(0, 2);
  const length = IBAN_LENGTHS[country];
  if (length !== undefined && x.length !== length) return false;
  if (country === "BE" && !belgianCheckHolds(x.slice(4))) return false;
  return mod97((x.slice(4) + x.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55))) === 1;
}
