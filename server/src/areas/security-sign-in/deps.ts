import { createHash } from "node:crypto";
import { resolveTxt } from "node:dns/promises";
import { ssoProviderFromSettings } from "../../adapters/sso/index.js";
import type { SsoKind, SsoProvider } from "../../adapters/sso/index.js";
import { ServerEnv as ServerEnvSchema } from "../../ports/env.js";
import { ApiFailure } from "../../ports/http.js";
import type { Ports, ServerEnv } from "../../ports/index.js";

/**
 * What sign-in reads from the settings and the ports (core seams of 16 Dec: TRAMP_SECRET_KEY and the SSO settings in
 * server/src/ports/env.ts, the IP lookup in Ports.ipPlace). Tests swap a part with setSignInDeps.
 */
export interface SignInDeps {
  /** A 32-byte key derived from TRAMP_SECRET_KEY: seals authenticator secrets, signs sign-in states. */
  secretKey(env: ServerEnv): Buffer;
  /** The Google or Microsoft provider from the settings, or null when the copy has none set up. */
  sso(kind: SsoKind, env: ServerEnv): SsoProvider | null;
  /** The place and network of an IP; "unknown" (both null) without an IP database. */
  placeOf(ports: Ports, ip: string): Promise<{ place: string | null; network: string | null }>;
  /** The TXT records of a DNS name (the domain check of SEC-06); throws with the resolver's code (ENOTFOUND...). */
  txtOf(name: string): Promise<string[]>;
  /**
   * TRAMP_TRUST_PROXY_HEADERS=yes: the proxy in front of tramp sets or strips the country and network headers, so
   * they are read (device.ts requestFactsOf); otherwise they are ignored. The service's own setting (env.ts) when the
   * call carries it; a call with none (a bare function call) reads the same setting from the process.
   */
  trustProxyHeaders(env: ServerEnv | null): boolean;
}

const DEFAULTS: SignInDeps = {
  secretKey(env) {
    const raw = env.TRAMP_SECRET_KEY;
    if (raw === undefined) throw new ApiFailure("not_built", "TRAMP_SECRET_KEY is not set: authenticator secrets cannot be sealed and sign-in states cannot be signed");
    return createHash("sha256").update(`tramp-sign-in:${raw}`).digest();
  },
  sso(kind, env) {
    const settings: Readonly<Record<string, string | undefined>> = {
      TRAMP_GOOGLE_CLIENT_ID: env.TRAMP_GOOGLE_CLIENT_ID,
      TRAMP_GOOGLE_CLIENT_SECRET_FILE: env.TRAMP_GOOGLE_CLIENT_SECRET_FILE,
      TRAMP_MICROSOFT_CLIENT_ID: env.TRAMP_MICROSOFT_CLIENT_ID,
      TRAMP_MICROSOFT_CLIENT_SECRET_FILE: env.TRAMP_MICROSOFT_CLIENT_SECRET_FILE,
    };
    return ssoProviderFromSettings(kind, (name) => settings[name]);
  },
  async placeOf(ports, ip) {
    return ports.ipPlace ? ports.ipPlace.placeOf(ip) : { place: null, network: null };
  },
  trustProxyHeaders(env) {
    const setting = env?.TRAMP_TRUST_PROXY_HEADERS ?? ServerEnvSchema.shape.TRAMP_TRUST_PROXY_HEADERS.safeParse(process.env["TRAMP_TRUST_PROXY_HEADERS"]).data;
    return setting === "yes";
  },
  async txtOf(name) {
    const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(Object.assign(new Error(`DNS answered nothing in 5 s for ${name}`), { code: "ETIMEOUT" })), 5_000).unref());
    return (await Promise.race([resolveTxt(name), timeout])).map((parts) => parts.join(""));
  },
};

let current: SignInDeps = DEFAULTS;

export function signInDeps(): SignInDeps {
  return current;
}

/** Swaps some dependencies (tests: a local fake provider, a fixed key). Returns the undo. */
export function setSignInDeps(partial: Partial<SignInDeps>): () => void {
  const before = current;
  current = { ...current, ...partial };
  return () => {
    current = before;
  };
}
