import type pg from "pg";
import type { Clock, Session } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { insertAuthCode } from "../adapters/auth-code-store.js";
import { getAppByClientId } from "../adapters/dev-app-store.js";
import { addSeconds } from "../domain/basics.js";
import { DEV_AUTH_CODE_SECONDS } from "../domain/constants.js";
import { allowedRedirects } from "../adapters/redirect-allowlist-store.js";
import { redirectAllowed } from "../domain/redirect.js";
import { readOnlyScopes } from "../domain/scopes.js";
import { randomToken, sha256 } from "../domain/secrets.js";

export interface ConsentInput {
  clientId: string;
  redirectUri: string;
  scopes: string[];
  access: "full" | "read_only";
  state: string;
  codeChallenge: string | null;
}

/** "This link is not valid": an unknown client, a redirect address not exact or not allowlisted, or no `state`. Never redirects. */
const notValid = (why: string) => new ApiFailure("invalid", `This link is not valid: ${why}`);

/**
 * POST /v1/oauth/authorize (giveConsent, DEV-08, DEV-29): the signed-in person allows an app to act as them. The
 * redirect address must match a registered one exactly and `state` is required, both checked BEFORE any code is made.
 * Read-only keeps only the `:read` scopes. The code is valid 5 minutes, once; only its SHA-256 is stored.
 * Answers where to send the browser: the redirect address with `code` and `state`.
 */
export async function giveConsent(deps: { db: Pick<pg.Pool, "query">; clock: Clock }, session: Session, input: ConsentInput): Promise<{ redirectTo: string }> {
  if (input.state.trim() === "") throw notValid("state is required");
  const app = await getAppByClientId(deps.db, input.clientId);
  if (app === null || app.organisationId !== session.organisationId) throw notValid("unknown client");
  if (!app.grantTypes.includes("authorization_code")) throw notValid("this app does not use person sign-in");
  if (!redirectAllowed(app, await allowedRedirects(deps.db, session.organisationId), input.redirectUri)) throw notValid("the redirect address is not registered exactly");
  if (app.state !== "active") throw new ApiFailure("not_allowed", `the app is ${app.state ?? "unknown"}, not active`);
  const outside = input.scopes.filter((s) => !app.scopes.includes(s));
  if (outside.length > 0) throw notValid(`the app holds no ${outside.join(", ")}`);
  const scopes = input.access === "read_only" ? readOnlyScopes(input.scopes) : [...new Set(input.scopes)];
  const code = randomToken(43);
  await insertAuthCode(deps.db, {
    codeSha256: sha256(code), organisationId: app.organisationId, appId: app.id, personId: session.personId, redirectUri: input.redirectUri,
    scopes, access: input.access, state: input.state, pkceChallenge: input.codeChallenge, expiresAt: addSeconds(deps.clock.now(), DEV_AUTH_CODE_SECONDS), usedAt: null,
  });
  const to = new URL(input.redirectUri);
  to.searchParams.set("code", code);
  to.searchParams.set("state", input.state);
  return { redirectTo: to.toString() };
}
