import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Time codes of authenticator apps (RFC 6238 over RFC 4226): SHA-1, 6 digits, 30-second steps, the step before and
 * after accepted for clock drift. The secret is 20 random bytes shown once in base32 (what every app scans).
 */
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const STEP_SECONDS = 30;
const DIGITS = 6;

export function newTotpSecret(): string {
  return toBase32(randomBytes(20));
}

export function toBase32(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function fromBase32(text: string): Buffer {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of text.replace(/=+$/, "").toUpperCase()) {
    const i = ALPHABET.indexOf(ch);
    if (i < 0) throw new Error("not base32");
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** The 6-digit code of a secret at an instant (ms since epoch). */
export function totpAt(secretBase32: string, atMs: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(atMs / 1000 / STEP_SECONDS)));
  const mac = createHmac("sha1", fromBase32(secretBase32)).update(counter).digest();
  const offset = (mac[mac.length - 1] ?? 0) & 15;
  const n = (mac.readUInt32BE(offset) & 0x7fffffff) % 10 ** DIGITS;
  return String(n).padStart(DIGITS, "0");
}

/** True when `code` is the code of the step at `atMs`, or of the step just before or after it. */
export function totpMatches(secretBase32: string, code: string, atMs: number): boolean {
  if (!/^\d{6}$/.test(code)) return false;
  const want = Buffer.from(code);
  return [-1, 0, 1].some((d) => timingSafeEqual(Buffer.from(totpAt(secretBase32, atMs + d * STEP_SECONDS * 1000)), want));
}

/** The otpauth address an app scans (no secret is logged; the answer carrying it is shown once). */
export function otpauthUrl(input: { secret: string; account: string; issuer: string }): string {
  const label = encodeURIComponent(`${input.issuer}:${input.account}`);
  return `otpauth://totp/${label}?secret=${input.secret}&issuer=${encodeURIComponent(input.issuer)}&digits=6&period=30`;
}
