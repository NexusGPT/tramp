import { dbOf } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { OAUTH_STATE_MINUTES } from "../constants.js";
import type { SignInMethod } from "../constants.js";
import { signInDeps } from "../deps.js";
import { newToken, signValue, tokenHash } from "../secret-box.js";
import { methodsFor } from "../methods.js";
import { activeSamlProvider } from "../idp-of.js";
import { samlFor } from "../saml.js";
import { personOfEmail } from "../stores/person-store.js";
import { samlRouteOfEmail } from "../stores/domain-store.js";
import { readSecuritySetting } from "../stores/settings-store.js";

export interface StartInput {
  email: unknown;
  provider: unknown;
  deviceToken: string | null;
}

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}$/;

/** The address the provider sends the browser back to (it must match the provider's registered address). */
export function callbackUrl(publicUrl: string | undefined, provider: "google" | "microsoft"): string {
  return `${(publicUrl ?? "http://localhost:3000").replace(/\/$/, "")}/v1/auth/oauth/${provider}/callback`;
}

/**
 * SEC-07: an email whose domain is a VERIFIED domain of an active SAML provider goes to that provider when SAML is
 * asked for, or is the role's only way in. The library records the request id, so only its answer is accepted (H9).
 */
async function samlRedirect(ctx: UseCaseContext, email: string, wanted: boolean): Promise<string | null> {
  if (!wanted) return null;
  const db = dbOf(ctx);
  const route = await samlRouteOfEmail(db, email);
  if (route === null || !route.verified) return null;
  const provider = await activeSamlProvider(db, ctx.ports.files, route.providerId);
  if (provider === null) return null;
  return samlFor({ publicUrl: ctx.env.TRAMP_PUBLIC_URL, providerId: route.providerId, idp: provider.idp }).getAuthorizeUrlAsync("", {});
}

/**
 * POST /v1/auth/start (startSignIn, SEC-07): the ways in for a typed email. An unknown email gets the same list
 * shape as a known one (never "this email has no account"). With `provider` google or microsoft, the answer also
 * carries the provider page to open, with a state tramp signed (provider, device, expiry, nonce): the callback
 * refuses any state tramp did not make. Whether that method is allowed for the person's role is decided at the
 * callback, on the account the provider names (SEC-03).
 */
export async function startSignIn(ctx: UseCaseContext, input: StartInput): Promise<{ methods: SignInMethod[]; redirectUrl?: string }> {
  const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  if (!EMAIL.test(email)) throw new ApiFailure("invalid", "an email address is needed", { fields: [{ path: "/email", problem: "an email address" }] });
  const db = dbOf(ctx);
  const person = await personOfEmail(db, email);
  const setting = person ? await readSecuritySetting(db, person.organisationId) : null;
  const methods = person
    ? methodsFor({ roleKey: person.roleKey, saved: setting?.methodsByRole ?? null, isException: setting?.methodExceptions.includes(person.id) ?? false })
    : methodsFor({ roleKey: "", saved: null, isException: false });
  const saml = await samlRedirect(ctx, email, input.provider === "saml" || (methods.length === 1 && methods[0] === "saml"));
  if (saml !== null) return { methods, redirectUrl: saml };
  if (input.provider !== "google" && input.provider !== "microsoft") return { methods };
  const sso = signInDeps().sso(input.provider, ctx.env);
  if (sso === null) return { methods };
  const state = signValue(signInDeps().secretKey(ctx.env), {
    p: input.provider,
    d: input.deviceToken === null ? null : tokenHash(input.deviceToken),
    exp: Date.parse(ctx.ports.clock.now()) + OAUTH_STATE_MINUTES * 60_000,
    n: newToken(),
  });
  return { methods, redirectUrl: sso.authorizeUrl({ state, redirectUri: callbackUrl(ctx.env.TRAMP_PUBLIC_URL, input.provider), loginHint: email }) };
}
