import { dbOf } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import type { Origin } from "../device.js";
import { activeSamlProvider } from "../idp-of.js";
import { methodsFor } from "../methods.js";
import { samlFor } from "../saml.js";
import { personOfEmail } from "../stores/person-store.js";
import { samlRouteOfEmail } from "../stores/domain-store.js";
import { readSecuritySetting } from "../stores/settings-store.js";
import { openFor } from "./complete-sign-in.js";
import type { SignInAnswer } from "./complete-sign-in.js";

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}$/;

/**
 * POST /v1/auth/saml/{providerId}/acs (finishSaml, SEC-04 to SEC-07). @node-saml/node-saml checks the signature
 * against the certificate of the provider's metadata, the audience, the times and that the answer answers a request
 * tramp made (H9). Then tramp checks the account's email domain is a VERIFIED domain of THIS provider (H8) and that
 * the person's role allows SAML. No second step follows SAML (rule R11). Every refusal is `not_allowed`.
 */
export async function finishSaml(ctx: UseCaseContext, input: { providerId: string; samlResponse: unknown; relayState: unknown; origin: Origin }): Promise<SignInAnswer> {
  if (typeof input.samlResponse !== "string" || input.samlResponse.length === 0) throw new ApiFailure("not_allowed", "no SAML answer was sent");
  const db = dbOf(ctx);
  const provider = await activeSamlProvider(db, ctx.ports.files, input.providerId);
  if (provider === null) throw new ApiFailure("not_allowed", "no such SAML provider");
  let email: string;
  try {
    const { profile } = await samlFor({ publicUrl: ctx.env.TRAMP_PUBLIC_URL, providerId: input.providerId, idp: provider.idp }).validatePostResponseAsync({ SAMLResponse: input.samlResponse, RelayState: typeof input.relayState === "string" ? input.relayState : "" });
    const said = typeof profile?.["email"] === "string" ? profile["email"] : (profile?.nameID ?? "");
    email = said.trim().toLowerCase();
  } catch (error) {
    throw new ApiFailure("not_allowed", `the SAML answer was refused: ${(error as Error).message}`);
  }
  if (!EMAIL.test(email)) throw new ApiFailure("not_allowed", "the SAML answer names no email");
  const route = await samlRouteOfEmail(db, email);
  if (route === null || route.providerId !== input.providerId || !route.verified) throw new ApiFailure("not_allowed", "this email domain is not a verified domain of this provider: use another method");
  const person = await personOfEmail(db, email);
  if (person === null || person.organisationId !== provider.organisationId) throw new ApiFailure("not_allowed", "no access");
  const setting = await readSecuritySetting(db, person.organisationId);
  const allowed = methodsFor({ roleKey: person.roleKey, saved: setting.methodsByRole, isException: setting.methodExceptions.includes(person.id) });
  if (!allowed.includes("saml")) throw new ApiFailure("not_allowed", "SAML sign-in is off for your role");
  return openFor(ctx, db, person, "saml", "provider", input.origin);
}
