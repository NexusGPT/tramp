import type { IncomingHttpHeaders } from "node:http";
import type { FastifyRequest } from "fastify";
import { callOf } from "../../core/context.js";
import { signInDeps } from "./deps.js";
import { tokenHash } from "./secret-box.js";

/**
 * Where a sign-in comes from. `deviceToken` is the random value a browser keeps in a cookie and an app in its
 * Keychain; only its hash is ever stored. The name is read from the User-Agent ("Chrome on Mac").
 */
export interface Origin {
  ip: string;
  device: string;
  deviceHash: string | null;
  /** The country (2 letters) and network provider the proxy passes (requestFactsOf); null when it passes none. */
  country?: string | null;
  network?: string | null;
}

/** What a request says about where it comes from: its IP, its browser, and the proxy's country and network headers. */
export interface RequestFacts {
  ip: string;
  userAgent: string | null;
  country: string | null;
  network: string | null;
}

const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? (v[0] ?? "") : (v ?? "")).trim();

/**
 * Reads the request facts. Country: `x-tramp-country`, else Cloudflare's `cf-ipcountry`, two letters ("XX", unknown,
 * reads as none). Network: `x-tramp-network`, 1 to 100 printable characters. Both are read ONLY when
 * TRAMP_TRUST_PROXY_HEADERS=yes (the proxy in front of tramp sets or strips them, docs/CORE-SEAMS-V2.md); otherwise
 * they are ignored and a client cannot write its own place into the sign_in row or the alert.
 */
export function requestFactsOf(q: { ip: string; headers: IncomingHttpHeaders }): RequestFacts {
  if (!signInDeps().trustProxyHeaders(callOf(q as FastifyRequest)?.ctx.env ?? null)) return { ip: q.ip, userAgent: one(q.headers["user-agent"]) || null, country: null, network: null };
  const country = (one(q.headers["x-tramp-country"]) || one(q.headers["cf-ipcountry"])).toUpperCase();
  const network = one(q.headers["x-tramp-network"]);
  return {
    ip: q.ip,
    userAgent: one(q.headers["user-agent"]) || null,
    country: /^[A-Z]{2}$/.test(country) && country !== "XX" ? country : null,
    network: /^[\x20-\x7E]{1,100}$/.test(network) ? network : null,
  };
}

export function deviceNameOf(userAgent: string | undefined): string {
  const ua = userAgent ?? "";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : /tramp/i.test(ua) ? "tramp app" : "a browser";
  const system = /iPhone|iPad/.test(ua) ? "iPhone" : /Mac OS X|Macintosh/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /Linux/.test(ua) ? "Linux" : "an unknown system";
  return `${browser} on ${system}`;
}

/** The device token of a call: the body's deviceToken, else the tramp_device cookie. Null when neither is usable. */
export function deviceTokenOf(input: { bodyToken: unknown; cookieHeader: string | undefined }): string | null {
  if (typeof input.bodyToken === "string" && /^[A-Za-z0-9_-]{8,128}$/.test(input.bodyToken)) return input.bodyToken;
  const match = /(?:^|;\s*)tramp_device=([A-Za-z0-9_-]{8,128})/.exec(input.cookieHeader ?? "");
  return match?.[1] ?? null;
}

export function originOf(input: { facts: RequestFacts; deviceToken: string | null }): Origin {
  const f = input.facts;
  return { ip: f.ip, device: deviceNameOf(f.userAgent ?? undefined), deviceHash: input.deviceToken === null ? null : tokenHash(input.deviceToken), country: f.country, network: f.network };
}
