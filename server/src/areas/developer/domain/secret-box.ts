import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * A notice signing secret is a secret tramp must READ to sign, so it is stored encrypted, never hashed (section 5,
 * the stored-secret rule of security-roles.md: encrypted with TRAMP_SECRET_KEY). AES-256-GCM, a fresh 12-byte nonce
 * per value; the stored bytes are nonce (12) + tag (16) + ciphertext.
 */
export interface SecretBox {
  seal(plain: string): Buffer;
  open(sealed: Buffer): string;
}

/** The box of one key. The key setting is a core seam (handoff): the service's settings do not carry it yet. */
export function secretBoxOf(keyMaterial: string): SecretBox {
  if (keyMaterial.length < 32) throw new Error("the secret key must hold at least 32 characters");
  const key = createHash("sha256").update(keyMaterial, "utf8").digest();
  return {
    seal(plain) {
      const nonce = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, nonce);
      const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
      return Buffer.concat([nonce, cipher.getAuthTag(), body]);
    },
    open(sealed) {
      const decipher = createDecipheriv("aes-256-gcm", key, sealed.subarray(0, 12));
      decipher.setAuthTag(sealed.subarray(12, 28));
      return Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]).toString("utf8");
    },
  };
}
