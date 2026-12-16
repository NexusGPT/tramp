/**
 * Storage keys, shared by the disk and the S3-compatible store.
 * A key is a relative path of safe characters: it can never climb out of the store's folder or bucket.
 */

export const MAX_KEY_LENGTH = 512;

/** S3 refuses a presigned link valid longer than 7 days; the disk store keeps the same ceiling. */
export const MAX_SIGNED_SECONDS = 7 * 24 * 3600;

/** docs/CONSTANTS.md C18: the default lifetime of a signed read link, in seconds. */
export const SIGNED_LINK_SECONDS = 3600;

const KEY_SHAPE = /^[A-Za-z0-9][A-Za-z0-9._\-/]*$/;

/**
 * The key of a stored file, built from ids: `<entityId>/<documentId>/<fileName>` (the store itself does not scope
 * by organisation; the ids do). The file name is reduced to safe characters; an empty result becomes 'file'.
 */
export function documentFileKey(entityId: string, recordId: string, fileName: string): string {
  const safeName = fileName.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[._-]+/, "").slice(0, 120) || "file";
  const key = `${entityId}/${recordId}/${safeName}`;
  assertKey(key);
  return key;
}

/** Throws a plain Error (a caller defect, answered 500) when the key is not a safe relative path. */
export function assertKey(key: string): void {
  const segments = key.split("/");
  const safe =
    key.length > 0 &&
    key.length <= MAX_KEY_LENGTH &&
    KEY_SHAPE.test(key) &&
    segments.every((s) => s.length > 0 && s !== "." && s !== "..");
  if (!safe) throw new Error(`files: refused storage key ${JSON.stringify(key.slice(0, 80))}`);
}

/** Throws when a signed-read lifetime is not a whole number of seconds between 1 and 7 days. */
export function assertLifetime(seconds: number): void {
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > MAX_SIGNED_SECONDS) {
    throw new Error(`files: a signed read lasts 1 to ${MAX_SIGNED_SECONDS} seconds, got ${seconds}`);
  }
}

/** RFC 3986 encoding: every byte except A-Z a-z 0-9 - _ . ~ (the SigV4 rule). */
export function uriEncode(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/** A key as a URL path: each segment encoded, the slashes kept. */
export function encodeKeyPath(key: string): string {
  return key.split("/").map(uriEncode).join("/");
}

/** Content-Disposition for a download that keeps the original file name. */
export function attachmentDisposition(fileName: string): string {
  const ascii = fileName.replace(/[^\x20-\x7e]|["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${uriEncode(fileName)}`;
}
