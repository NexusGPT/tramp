import { generateAuthenticationOptions } from "@simplewebauthn/server";
import { dbOf } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import type { Origin } from "../device.js";
import { newToken } from "../secret-box.js";
import { passkeysOf } from "../stores/passkey-store.js";
import { personOfEmail } from "../stores/person-store.js";
import { holdChallenge, passkeyAllowed, relyingParty } from "../webauthn.js";
import { passkeySecondStepOptions } from "./passkey-second-step.js";

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}$/;

/**
 * POST /v1/auth/passkey/options (passkeyOptions, SEC-09): the challenge of a passkey sign-in, and the token that
 * carries it to POST /v1/auth/passkey/verify. A passkey is offered where the email code is allowed for the person.
 * N4: every email gets the SAME answer shape, with an empty credential list (the browser offers the person's own
 * passkeys, which are discoverable): an unknown email, a person with no passkey or one whose methods leave out the
 * email code get a token that no answer can use. An email address is never confirmed or denied.
 */
export async function passkeyOptions(ctx: UseCaseContext, input: { email: unknown; pendingToken?: unknown; origin: Origin }): Promise<{ options: unknown; pendingToken: string }> {
  // With a second-step pendingToken and no email: the passkey as the second step (passkey-second-step.ts).
  if (input.email === undefined && input.pendingToken !== undefined) return passkeySecondStepOptions(ctx, { pendingToken: input.pendingToken });
  const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  if (!EMAIL.test(email)) throw new ApiFailure("invalid", "an email address is needed", { fields: [{ path: "/email", problem: "an email address" }] });
  const db = dbOf(ctx);
  const rp = relyingParty(ctx.env);
  const person = await personOfEmail(db, email);
  const keys = person !== null && (await passkeyAllowed(db, person)) ? await passkeysOf(db, { organisationId: person.organisationId, personId: person.id }) : [];
  const options = await generateAuthenticationOptions({
    rpID: rp.rpID,
    allowCredentials: [],
    userVerification: "required",
    timeout: 300_000,
  });
  if (person === null || keys.length === 0) return { options, pendingToken: newToken() };
  const pendingToken = await holdChallenge(db, { organisationId: person.organisationId, personId: person.id, kind: "passkey_challenge", challenge: options.challenge, ip: input.origin.ip, device: input.origin.device, now: ctx.ports.clock.now() });
  return { options, pendingToken };
}
