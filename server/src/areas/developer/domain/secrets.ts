import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { CLIENT_ID_PREFIX, CLIENT_SECRET_PREFIX, SECRET_HINT_LENGTH } from "./constants.js";

/**
 * Keys and secrets tramp issues (client secrets, tokens, codes) are stored only as a SHA-256 hash (section 5, like
 * `tap_token`). The value is shown once, at creation; nothing reads it back.
 */

const URL_SAFE = /[^A-Za-z0-9]/g;

/** `bytes` random bytes as letters and digits only (base64 without its three non-alphanumeric characters). */
export function randomToken(bytes = 32): string {
  let out = "";
  while (out.length < bytes) out += randomBytes(bytes).toString("base64").replace(URL_SAFE, "");
  return out.slice(0, bytes);
}

export function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/** Compares a presented value with a stored hash in constant time (a wrong secret takes as long as a near miss). */
export function matchesHash(presented: string, storedSha256: string): boolean {
  const a = Buffer.from(sha256(presented), "hex");
  const b = Buffer.from(storedSha256, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The last characters a page may show of a secret (DEV-01: `•••• 7Q2c`). */
export function secretHint(secret: string): string {
  return secret.slice(-SECRET_HINT_LENGTH);
}

export function newClientId(): string {
  return `${CLIENT_ID_PREFIX}${randomToken(12).toLowerCase()}`;
}

export function newClientSecret(): string {
  return `${CLIENT_SECRET_PREFIX}${randomToken(40)}`;
}

/** A token value: its kind's prefix (DEV-12) then 40 random letters and digits. */
export function newTokenValue(prefix: string): string {
  return `${prefix}${randomToken(40)}`;
}
