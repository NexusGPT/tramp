import { readFileSync } from "node:fs";
import { ENDPOINTS, oidcProvider } from "./oidc.js";
import type { SsoKind, SsoProvider } from "./oidc.js";

export { oidcProvider, SsoError } from "./oidc.js";
export type { OidcConfig, SsoKind, SsoProvider } from "./oidc.js";

const PREFIX: Readonly<Record<SsoKind, string>> = { google: "TRAMP_GOOGLE", microsoft: "TRAMP_MICROSOFT" };

/**
 * The provider of one kind from the settings, or null when the copy has none set up. The client id is a setting
 * (`TRAMP_MICROSOFT_CLIENT_ID`); the client secret is a key, so the setting names a FILE that holds it
 * (`TRAMP_MICROSOFT_CLIENT_SECRET_FILE`, a chmod-600 file under ~/.tramp-secrets/), read at call time and never logged.
 * Hand-back (core seam): these two settings join server/src/ports/env.ts.
 */
export function ssoProviderFromSettings(kind: SsoKind, read: (name: string) => string | undefined = (n) => process.env[n]): SsoProvider | null {
  const clientId = read(`${PREFIX[kind]}_CLIENT_ID`);
  const secretFile = read(`${PREFIX[kind]}_CLIENT_SECRET_FILE`);
  if (!clientId || !secretFile) return null;
  let clientSecret: string;
  try {
    clientSecret = readFileSync(secretFile, "utf8").trim();
  } catch {
    return null;
  }
  return oidcProvider({ kind, ...ENDPOINTS[kind], clientId, clientSecret });
}
