import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Signed tokens of this area: the one link of a notice (rule 7.9) and the one-click unsubscribe (NOTE-06). A token is
 * its parts joined by "." and a 16-byte HMAC-SHA256 of "<purpose>:<parts>", base64url. It stays under Fastify's
 * 100-character path parameter: a link token is the notice id and its mac (the notice row holds the recipient and
 * the expiry); an unsubscribe token is person, group and channel. The purpose is signed, so a link token never
 * passes as an unsubscribe token. Nothing secret travels in a token.
 */
const PART = /^[a-z0-9_]{1,48}$/;
const mac = (secret: string, purpose: string, body: string) => createHmac("sha256", secret).update(`${purpose}:${body}`).digest().subarray(0, 16);

export function sign(secret: string, purpose: "link" | "unsubscribe", parts: readonly string[]): string {
  if (!parts.every((p) => PART.test(p))) throw new Error("a token part is lowercase letters, digits and _ only");
  const body = parts.join(".");
  return `${body}.${mac(secret, purpose, body).toString("base64url")}`;
}

/** The parts of a token this secret signed for this purpose, with the expected count, else null. */
export function verify(secret: string, purpose: "link" | "unsubscribe", token: string, count: number): string[] | null {
  const all = token.split(".");
  if (all.length !== count + 1) return null;
  const parts = all.slice(0, count);
  if (!parts.every((p) => PART.test(p))) return null;
  const given = Buffer.from(all[count] ?? "", "base64url");
  const wanted = mac(secret, purpose, parts.join("."));
  return given.length === wanted.length && timingSafeEqual(given, wanted) ? parts : null;
}

/** A secret for this process when the service has no TRAMP_FILES_LINK_SECRET: links then die with the process. */
let processSecret: string | null = null;
export function linkSecret(configured: string | undefined): string {
  if (configured !== undefined && configured.length >= 32) return configured;
  processSecret ??= randomBytes(32).toString("hex");
  return processSecret;
}

/**
 * Slack's request signature (version v0): HMAC-SHA256 of "v0:<timestamp>:<raw body>" with the signing secret,
 * compared in constant time; a timestamp older than `maxAgeSeconds` is refused (SLACK_SIGNATURE_MAX_AGE_SECONDS).
 */
export function slackSignatureValid(input: { secret: string; timestamp: string | undefined; signature: string | undefined; rawBody: string; nowSeconds: number; maxAgeSeconds: number }): boolean {
  const { secret, timestamp, signature, rawBody, nowSeconds, maxAgeSeconds } = input;
  if (timestamp === undefined || signature === undefined || !/^\d{1,12}$/.test(timestamp)) return false;
  if (Math.abs(nowSeconds - Number(timestamp)) > maxAgeSeconds) return false;
  const wanted = Buffer.from(`v0=${createHmac("sha256", secret).update(`v0:${timestamp}:${rawBody}`).digest("hex")}`);
  const given = Buffer.from(signature);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}
