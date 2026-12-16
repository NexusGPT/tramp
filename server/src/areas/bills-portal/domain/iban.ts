/**
 * An IBAN typed by a supplier in the portal: refused unless its check digits are right, so a typo never reaches the
 * payer's approval screen (coordinator ruling, wave 2b). Two rules:
 * - ISO 13616: the four first characters moved to the end, letters as 10 to 35, the number mod 97 is 1;
 * - Belgium (BE): 12 digits after the check digits, and the first 10 of them mod 97 (0 counts as 97) equal the last 2.
 * Kept in the printed form of the seed's IBANs (groups of four).
 */
const mod97 = (digits: string): number => {
  let rest = 0;
  for (const d of digits) rest = (rest * 10 + Number(d)) % 97;
  return rest;
};

function belgianOk(bban: string): boolean {
  if (!/^[0-9]{12}$/.test(bban)) return false;
  const rest = mod97(bban.slice(0, 10));
  return (rest === 0 ? 97 : rest) === Number(bban.slice(10));
}

export function printedIban(raw: string): string | null {
  const compact = raw.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{2}[0-9]{2}[0-9A-Z]{11,30}$/.test(compact)) return null;
  const moved = compact.slice(4) + compact.slice(0, 4);
  const digits = [...moved].map((ch) => (/[0-9]/.test(ch) ? ch : String(ch.charCodeAt(0) - 55))).join("");
  if (mod97(digits) !== 1) return null;
  if (compact.startsWith("BE") && !belgianOk(compact.slice(4))) return null;
  return compact.replace(/(.{4})/g, "$1 ").trim();
}
