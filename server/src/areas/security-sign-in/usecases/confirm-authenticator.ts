import { dbOf, notFound, sessionOf } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { signInDeps } from "../deps.js";
import { openSecret } from "../secret-box.js";
import { listAuthenticators, markAuthenticatorUsed, sealedSecretsOf } from "../stores/authenticator-store.js";
import type { AuthenticatorView } from "../stores/authenticator-store.js";
import { totpMatches } from "../totp.js";

const CODE = /^\d{6}$/;

/**
 * POST /v1/me/authenticators/confirm (confirmAuthenticator, SEC-14): the person types the first code their app shows,
 * for the app just added (`id`), and tramp checks it against that app's sealed secret. The right code answers the
 * app (its last use set); a wrong one is `invalid` ("scan the code again"); another person's app is not found.
 * The app counts from its creation (POST /v1/me/authenticators); this step proves the scan worked.
 */
export async function confirmAuthenticator(ctx: UseCaseContext, input: { id: unknown; code: unknown }): Promise<AuthenticatorView> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const scope = { organisationId: session.organisationId, personId: session.personId };
  const code = typeof input.code === "string" ? input.code.trim() : "";
  if (!CODE.test(code)) throw new ApiFailure("invalid", "the 6-digit code the app shows", { fields: [{ path: "/code", problem: "6 digits" }] });
  const app = (await sealedSecretsOf(db, scope)).find((a) => a.id === input.id);
  if (app === undefined) throw notFound();
  const now = ctx.ports.clock.now();
  if (!totpMatches(openSecret(signInDeps().secretKey(ctx.env), app.sealed), code, Date.parse(now))) {
    throw new ApiFailure("invalid", "this code does not match the app: scan the code again", { fields: [{ path: "/code", problem: "the code of this app" }] });
  }
  await markAuthenticatorUsed(db, app.id, now);
  const confirmed = (await listAuthenticators(db, scope)).find((a) => a.id === app.id);
  if (confirmed === undefined) throw notFound();
  return confirmed;
}
