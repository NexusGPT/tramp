import { createPrivateKey, sign } from "node:crypto";
import type { KeyObject } from "node:crypto";

/**
 * Apple's provider token: a JWT signed ES256 with the team's .p8 key. Apple accepts a token for one hour and
 * refuses one refreshed more often than every 20 minutes, so it is reused for 50 minutes.
 * The key stays a server setting (APNS_KEY_P8); no message, log line or error ever carries it.
 */
export const TOKEN_REUSE_SECONDS = 50 * 60;

export interface ApnsKeySettings {
  keyId: string;
  teamId: string;
  keyP8: string;
}

/** Reads the PEM; a setting pasted on one line with literal "\n" is accepted. Throws without the key text. */
export function parseApnsKey(keyP8: string): KeyObject {
  const pem = keyP8.includes("\\n") ? keyP8.replace(/\\n/g, "\n") : keyP8;
  try {
    const key = createPrivateKey(pem);
    if (key.asymmetricKeyType !== "ec") throw new Error("not an EC key");
    return key;
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    throw new Error(`APNS_KEY_P8 is not a usable P-256 private key (${why})`);
  }
}

const base64url = (data: string | Buffer) => Buffer.from(data).toString("base64url");

export function signProviderToken(settings: ApnsKeySettings, key: KeyObject, issuedAtSeconds: number): string {
  const header = base64url(JSON.stringify({ alg: "ES256", kid: settings.keyId }));
  const claims = base64url(JSON.stringify({ iss: settings.teamId, iat: issuedAtSeconds }));
  const signature = sign("sha256", Buffer.from(`${header}.${claims}`), { key, dsaEncoding: "ieee-p1363" });
  return `${header}.${claims}.${base64url(signature)}`;
}

/** Hands out the current token; `renew()` after Apple answers ExpiredProviderToken. */
export function providerTokens(settings: ApnsKeySettings, nowSeconds: () => number = () => Math.floor(Date.now() / 1000)) {
  const key = parseApnsKey(settings.keyP8);
  let current: { token: string; issuedAt: number } | null = null;
  return {
    token(): string {
      const now = nowSeconds();
      if (current === null || now - current.issuedAt >= TOKEN_REUSE_SECONDS) {
        current = { token: signProviderToken(settings, key, now), issuedAt: now };
      }
      return current.token;
    },
    renew(): void {
      current = null;
    },
  };
}
