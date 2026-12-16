/**
 * Google and Microsoft sign-in through the customer's own account (SEC-01, SEC-02): the OAuth 2.0 code flow with
 * the OpenID userinfo answer. One adapter, two endpoint sets. Every call carries a time limit; an error carries the
 * provider's REAL answer (status and body), never a generic message. No token or secret is logged.
 */
export type SsoKind = "google" | "microsoft";

export interface SsoProvider {
  kind: SsoKind;
  /** The provider page the browser is sent to (startSignIn's redirectUrl). */
  authorizeUrl(input: { state: string; redirectUri: string; loginHint: string | null }): string;
  /** The code the provider sent back -> the account's verified email. */
  exchange(input: { code: string; redirectUri: string }): Promise<{ email: string; subject: string }>;
}

export interface OidcConfig {
  kind: SsoKind;
  authorizeEndpoint: string;
  tokenEndpoint: string;
  userinfoEndpoint: string;
  clientId: string;
  clientSecret: string;
  timeoutMs?: number;
}

export const ENDPOINTS: Readonly<Record<SsoKind, Pick<OidcConfig, "authorizeEndpoint" | "tokenEndpoint" | "userinfoEndpoint">>> = {
  google: {
    authorizeEndpoint: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenEndpoint: "https://oauth2.googleapis.com/token",
    userinfoEndpoint: "https://openidconnect.googleapis.com/v1/userinfo",
  },
  microsoft: {
    authorizeEndpoint: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
    tokenEndpoint: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    userinfoEndpoint: "https://graph.microsoft.com/oidc/userinfo",
  },
};

export class SsoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SsoError";
  }
}

async function readJson(res: Response, what: string): Promise<Record<string, unknown>> {
  const text = await res.text();
  if (!res.ok) throw new SsoError(`${what} answered ${res.status}: ${text.slice(0, 300)}`);
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value === "object" && value !== null) return value as Record<string, unknown>;
  } catch {
    // fall through: the answer was not JSON
  }
  throw new SsoError(`${what} answered ${res.status} with a body that is not a JSON object: ${text.slice(0, 120)}`);
}

export function oidcProvider(config: OidcConfig): SsoProvider {
  const timeout = config.timeoutMs ?? 10_000;
  return {
    kind: config.kind,
    authorizeUrl({ state, redirectUri, loginHint }) {
      const q = new URLSearchParams({ client_id: config.clientId, response_type: "code", redirect_uri: redirectUri, scope: "openid email profile", state });
      if (loginHint) q.set("login_hint", loginHint);
      return `${config.authorizeEndpoint}?${q.toString()}`;
    },
    async exchange({ code, redirectUri }) {
      const form = new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirectUri, client_id: config.clientId, client_secret: config.clientSecret });
      const token = await readJson(
        await fetch(config.tokenEndpoint, { method: "POST", body: form, headers: { "content-type": "application/x-www-form-urlencoded" }, signal: AbortSignal.timeout(timeout) }),
        `${config.kind} token endpoint`,
      );
      const access = token["access_token"];
      if (typeof access !== "string") throw new SsoError(`${config.kind} token endpoint answered without access_token`);
      const info = await readJson(
        await fetch(config.userinfoEndpoint, { headers: { authorization: `Bearer ${access}` }, signal: AbortSignal.timeout(timeout) }),
        `${config.kind} userinfo endpoint`,
      );
      const email = info["email"];
      const subject = info["sub"];
      if (typeof email !== "string" || typeof subject !== "string") throw new SsoError(`${config.kind} userinfo has no email or sub`);
      if (info["email_verified"] === false) throw new SsoError(`${config.kind} says the email is not verified`);
      return { email: email.trim().toLowerCase(), subject };
    },
  };
}
