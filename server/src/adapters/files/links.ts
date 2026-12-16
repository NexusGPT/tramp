import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { brusselsDateTime } from "../../ports/index.js";
import type { SignedFileLink } from "@tramp/contracts";
import { assertKey, assertLifetime, encodeKeyPath } from "./keys.js";

/**
 * The signed links tramp serves itself (disk and postgres modes): `<publicUrl>/files/<key>?e&n&t&s`, carrying
 * the expiry, the file name, the type and an HMAC of all four. GET /files/{key} (no session) answers a link
 * only while its signature holds and its expiry is ahead. S3 links are signed by the store instead.
 */
export const LINK_PATH = "/files/";

export type SignedLinkRefusal = "malformed" | "bad_signature" | "expired";
export type CheckedLink = { ok: true; key: string; fileName: string; contentType: string } | { ok: false; why: SignedLinkRefusal };

export interface LinkSigner {
  sign(input: { key: string; fileName: string; contentType: string; expiresInSeconds: number }): SignedFileLink;
  check(url: string): CheckedLink;
  /** A one-use WRITE link: `<publicUrl>/files/<key>?e&t&z&w&s`, its HMAC over PUT, key, expiry, type and size. */
  signWrite(input: WriteLinkInput): { url: string; expiresAt: string };
  checkWrite(url: string): { ok: true; key: string; contentType: string; sizeBytes: number } | { ok: false; why: SignedLinkRefusal };
}
export interface WriteLinkInput {
  key: string;
  contentType: string;
  sizeBytes: number;
  expiresInSeconds: number;
}

/** The secret of a store: TRAMP_FILES_LINK_SECRET when set (links survive a restart), else random per process. */
export function linkSecret(setting: string | undefined): Uint8Array {
  return setting === undefined ? randomBytes(32) : new Uint8Array(Buffer.from(setting, "utf8"));
}

function mac(secret: Uint8Array, parts: { key: string; expires: number; fileName: string; contentType: string }, method = "GET"): string {
  return createHmac("sha256", secret)
    .update([method, parts.key, String(parts.expires), parts.fileName, parts.contentType].join("\n"))
    .digest("base64url");
}

function sameText(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function createLinkSigner(input: { publicUrl: string; secret: Uint8Array; now: () => Date }): LinkSigner {
  const base = input.publicUrl.replace(/\/+$/, "");
  return {
    sign({ key, fileName, contentType, expiresInSeconds }) {
      assertKey(key);
      assertLifetime(expiresInSeconds);
      const expires = Math.floor((input.now().getTime() + expiresInSeconds * 1000) / 1000);
      const query = new URLSearchParams({ e: String(expires), n: fileName, t: contentType, s: mac(input.secret, { key, expires, fileName, contentType }) });
      return { url: `${base}${LINK_PATH}${encodeKeyPath(key)}?${query.toString()}`, expiresAt: brusselsDateTime(new Date(expires * 1000)), fileName, contentType };
    },
    check(url) {
      let parsed: URL;
      try {
        parsed = new URL(url, base);
      } catch {
        return { ok: false, why: "malformed" };
      }
      const q = parsed.searchParams;
      const [e, fileName, contentType, sig] = [q.get("e"), q.get("n"), q.get("t"), q.get("s")];
      if (!parsed.pathname.startsWith(LINK_PATH) || e === null || fileName === null || contentType === null || sig === null) return { ok: false, why: "malformed" };
      let key: string;
      try {
        key = decodeURIComponent(parsed.pathname.slice(LINK_PATH.length));
        assertKey(key);
      } catch {
        return { ok: false, why: "malformed" };
      }
      const expires = Number(e);
      if (!Number.isInteger(expires)) return { ok: false, why: "malformed" };
      if (!sameText(sig, mac(input.secret, { key, expires, fileName, contentType }))) return { ok: false, why: "bad_signature" };
      if (input.now().getTime() >= expires * 1000) return { ok: false, why: "expired" };
      return { ok: true, key, fileName, contentType };
    },
    ...writeLinks(base, input.secret, input.now),
  };
}

/** The write half (PUT): the size takes the file name's place in the HMAC, under the method PUT. */
function writeLinks(base: string, secret: Uint8Array, now: () => Date): Pick<LinkSigner, "signWrite" | "checkWrite"> {
  return {
    signWrite({ key, contentType, sizeBytes, expiresInSeconds }) {
      assertKey(key);
      assertLifetime(expiresInSeconds);
      const expires = Math.floor((now().getTime() + expiresInSeconds * 1000) / 1000);
      const s = mac(secret, { key, expires, fileName: String(sizeBytes), contentType }, "PUT");
      const query = new URLSearchParams({ e: String(expires), t: contentType, z: String(sizeBytes), w: "put", s });
      return { url: `${base}${LINK_PATH}${encodeKeyPath(key)}?${query.toString()}`, expiresAt: brusselsDateTime(new Date(expires * 1000)) };
    },
    checkWrite(url) {
      const parsed = (() => { try { return new URL(url, base); } catch { return null; } })();
      const q = parsed?.searchParams;
      const [e, contentType, z, sig] = [q?.get("e"), q?.get("t"), q?.get("z"), q?.get("s")];
      if (!parsed || !parsed.pathname.startsWith(LINK_PATH) || q?.get("w") !== "put" || !e || !contentType || !z || !sig) return { ok: false, why: "malformed" };
      let key: string;
      try {
        key = decodeURIComponent(parsed.pathname.slice(LINK_PATH.length));
        assertKey(key);
      } catch {
        return { ok: false, why: "malformed" };
      }
      const [expires, sizeBytes] = [Number(e), Number(z)];
      if (!Number.isInteger(expires) || !Number.isInteger(sizeBytes)) return { ok: false, why: "malformed" };
      if (!sameText(sig, mac(secret, { key, expires, fileName: z, contentType }, "PUT"))) return { ok: false, why: "bad_signature" };
      if (now().getTime() >= expires * 1000) return { ok: false, why: "expired" };
      return { ok: true, key, contentType, sizeBytes };
    },
  };
}
