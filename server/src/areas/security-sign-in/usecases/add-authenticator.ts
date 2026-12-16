import { dbOf, sessionOf } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { MAX_AUTHENTICATORS } from "../constants.js";
import { signInDeps } from "../deps.js";
import { sealSecret } from "../secret-box.js";
import { requireStepUp } from "../step-up.js";
import { newTotpSecret, otpauthUrl } from "../totp.js";
import { addAuthenticator } from "../stores/authenticator-store.js";
import type { AuthenticatorView } from "../stores/authenticator-store.js";
import { personById } from "../stores/person-store.js";

/** The name of an app, as the person types it. */
export function appNameOf(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (name.length < 1 || name.length > 60) throw new ApiFailure("invalid", "an app name of 1 to 60 characters", { fields: [{ path: "/name", problem: "1 to 60 characters" }] });
  return name;
}

/**
 * POST /v1/me/authenticators (createAuthenticator, SEC-14): a new authenticator app, only after a step-up of THIS
 * session (SEC-17, step-up.ts). The secret is answered ONCE, with the address the app scans, and stored sealed (rule
 * R17); a sixth app is refused with "at most 5 apps".
 */
export async function createAuthenticator(ctx: UseCaseContext, input: { name: unknown; sessionToken: string | null }): Promise<AuthenticatorView & { secret: string; otpauthUrl: string }> {
  const name = appNameOf(input.name);
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  await requireStepUp(db, { sessionToken: input.sessionToken, personId: session.personId, now: ctx.ports.clock.now() });
  const person = await personById(db, { organisationId: session.organisationId, personId: session.personId });
  if (person === null) throw new ApiFailure("signed_out", "the person of this session is gone");
  const secret = newTotpSecret();
  const added = await addAuthenticator(db, {
    organisationId: session.organisationId,
    personId: session.personId,
    name,
    sealedSecret: sealSecret(signInDeps().secretKey(ctx.env), secret),
    secretLast4: secret.slice(-4),
    now: ctx.ports.clock.now(),
    max: MAX_AUTHENTICATORS,
  });
  if (added === null) throw new ApiFailure("conflict", `at most ${MAX_AUTHENTICATORS} apps`);
  return { ...added, secret, otpauthUrl: otpauthUrl({ secret, account: person.email, issuer: "tramp" }) };
}
