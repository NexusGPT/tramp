import { randomInt } from "node:crypto";

/**
 * The Belgian structured reference (OGM-VCS) of a repayment: 10 digits then 2 check digits, the first 10 modulo 97
 * (97 when that is 0). Stored as the 12 digits; shown as +++123/4567/89012+++.
 */
export function newStructuredReference(): string {
  const body = String(randomInt(1, 10_000_000_000)).padStart(10, "0");
  const check = Number(BigInt(body) % 97n) || 97;
  return `${body}${String(check).padStart(2, "0")}`;
}

export const showReference = (digits: string): string => `+++${digits.slice(0, 3)}/${digits.slice(3, 7)}/${digits.slice(7, 12)}+++`;

/** The 12 digits a bank movement's reference carries, when it is a structured reference with a valid check. */
export function referenceDigits(text: string | null): string | null {
  if (text === null) return null;
  const digits = text.replace(/\D/g, "");
  if (digits.length !== 12) return null;
  const check = Number(BigInt(digits.slice(0, 10)) % 97n) || 97;
  return Number(digits.slice(10)) === check ? digits : null;
}
