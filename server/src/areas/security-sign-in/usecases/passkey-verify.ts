import { dbOf } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import type { Origin } from "../device.js";
import { endPending } from "../stores/pending-store.js";
import { isActive, personById } from "../stores/person-store.js";
import { checkPasskeyAnswer } from "../passkey-check.js";
import { passkeyAllowed } from "../webauthn.js";
import { afterFirstStep, refuse } from "./complete-sign-in.js";
import type { SignInAnswer } from "./complete-sign-in.js";
import { passkeySecondStep, secondStepPendingOf } from "./passkey-second-step.js";
import { pendingOrRefuse } from "./second-step.js";

/**
 * POST /v1/auth/passkey/verify (passkeyVerify, SEC-09). The challenge is used once: its pending sign-in ends as the
 * answer arrives, before any check. Refusals, all `not_allowed`, each leaving a refused sign_in row: a challenge
 * expired or not the one held; a credential that is not the signing-in person's own (another person's or another
 * organisation's never signs in); an origin, RP id or signature the library refuses; a sign counter that does not
 * grow (a copied key). A passkey is a first step (SEC-15): the second-step rule decides what follows.
 */
export async function passkeyVerify(ctx: UseCaseContext, input: { pendingToken: unknown; response: unknown; origin: Origin }): Promise<SignInAnswer> {
  const db = dbOf(ctx);
  const now = ctx.ports.clock.now();
  // A second-step pending sign-in (the passkey as the SECOND step, SEC-18) goes its own way.
  const second = await secondStepPendingOf(db, input.pendingToken, now);
  if (second !== null) return passkeySecondStep(ctx, { ...second, response: input.response });
  const { hash, pending } = await pendingOrRefuse(db, input.pendingToken, now, "passkey");
  if (pending.method !== "passkey_challenge" || !(await endPending(db, hash))) throw new ApiFailure("not_allowed", "this sign-in has expired: start again");
  const person = await personById(db, { organisationId: pending.organisationId, personId: pending.personId });
  if (person === null || !isActive(person)) throw new ApiFailure("not_allowed", "no access");
  const origin = input.origin;
  if (!(await passkeyAllowed(db, person))) return refuse(ctx, db, person, "passkey", origin, now, "a passkey follows the email code, which your role does not allow");
  const checked = await checkPasskeyAnswer(db, { env: ctx.env, person, held: pending, raw: input.response, now });
  if (!checked.ok) return refuse(ctx, db, person, "passkey", origin, now, checked.why);
  return afterFirstStep(ctx, db, person, "passkey", origin);
}
