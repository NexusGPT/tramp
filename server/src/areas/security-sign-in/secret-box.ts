import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Rule R17 (SEC-64): a stored secret is encrypted with the customer key and never returned. AES-256-GCM, a random
 * 12-byte nonce per secret; the stored text is "v1.<nonce>.<tag>.<ciphertext>" in base64url. The key is 32 bytes
 * (hex or base64) read through deps.ts; nothing here logs a secret or a key.
 */
export function sealSecret(key: Buffer, plain: string): string {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", nonce, cipher.getAuthTag(), body].map((p) => (typeof p === "string" ? p : p.toString("base64url"))).join(".");
}

export function openSecret(key: Buffer, sealed: string): string {
  const [v, nonce, tag, body] = sealed.split(".");
  if (v !== "v1" || !nonce || !tag || body === undefined) throw new Error("not a sealed secret");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(nonce, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
}

/** The stored form of a token handed out once (protect links, pending sign-ins, trusted devices): its SHA-256. */
export function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** A random token of 32 base64url characters. */
export function newToken(): string {
  return randomBytes(24).toString("base64url");
}

/** Signs a small JSON value (the state of a Google or Microsoft sign-in) so tramp only accepts its own. */
export function signValue(key: Buffer, value: unknown): string {
  const body = Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${body}.${createHmac("sha256", key).update(body).digest("base64url")}`;
}

export function readSigned(key: Buffer, signed: string): unknown {
  const [body, mac] = signed.split(".");
  if (!body || !mac) return null;
  const want = createHmac("sha256", key).update(body).digest();
  const got = Buffer.from(mac, "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    return JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as unknown;
  } catch {
    return null;
  }
}
