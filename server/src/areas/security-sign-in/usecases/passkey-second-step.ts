import { generateAuthenticationOptions } from "@simplewebauthn/server";
import { dbOf } from "../../../core/index.js";
import type { CoreDatabase } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { PASSKEY_CHALLENGE_SECONDS } from "../constants.js";
import { checkPasskeyAnswer } from "../passkey-check.js";
import { tokenHash } from "../secret-box.js";
import { passkeysOf } from "../stores/passkey-store.js";
import { addPending, endPending, pendingOf, setPendingCode } from "../stores/pending-store.js";
import type { PendingRow } from "../stores/pending-store.js";
import { isActive, personById } from "../stores/person-store.js";
import { relyingParty } from "../webauthn.js";
import { openFor } from "./complete-sign-in.js";
import type { SignInAnswer } from "./complete-sign-in.js";
import { pendingOrRefuse } from "./second-step.js";

/**
 * A passkey as the SECOND step (SEC-18: it counts under strict two-step too). The challenge
 * of a second-step pending sign-in is held on its own row, keyed by that sign-in's token hash ("passkey_second", one
 * of PASSKEY_CEREMONIES: it answers nothing else), 5 minutes, used once whatever the answer.
 */
const heldKeyOf = (pendingHash: string): string => tokenHash(`second-step-passkey:${pendingHash}`);

/** The second-step pending sign-in a token carries, or null (unknown, expired, or a ceremony of another kind). */
export async function secondStepPendingOf(db: CoreDatabase, pendingToken: unknown, now: string): Promise<{ hash: string; pending: PendingRow } | null> {
  try {
    return await pendingOrRefuse(db, pendingToken, now);
  } catch {
    return null;
  }
}

/** POST /v1/auth/passkey/options with `pendingToken`: the challenge of the passkey second step. */
export async function passkeySecondStepOptions(ctx: UseCaseContext, input: { pendingToken: unknown }): Promise<{ options: unknown; pendingToken: string }> {
  const db = dbOf(ctx);
  const now = ctx.ports.clock.now();
  const { hash, pending } = await pendingOrRefuse(db, input.pendingToken, now);
  if ((await passkeysOf(db, { organisationId: pending.organisationId, personId: pending.personId })).length === 0) throw new ApiFailure("not_allowed", "you have no passkey");
  const options = await generateAuthenticationOptions({ rpID: relyingParty(ctx.env).rpID, allowCredentials: [], userVerification: "required" });
  const key = heldKeyOf(hash);
  const expiresAt = new Date(Date.parse(now) + PASSKEY_CHALLENGE_SECONDS * 1000).toISOString();
  await endPending(db, key);
  await addPending(db, key, { organisationId: pending.organisationId, personId: pending.personId, method: "passkey_second", deviceHash: pending.deviceHash, device: pending.device, ip: pending.ip, expiresAt });
  await setPendingCode(db, key, { codeSha256: tokenHash(options.challenge), expiresAt });
  return { options, pendingToken: String(input.pendingToken) };
}

/** POST /v1/auth/passkey/verify for a second-step pending sign-in: the person's own passkey opens the session once. */
export async function passkeySecondStep(ctx: UseCaseContext, input: { hash: string; pending: PendingRow; response: unknown }): Promise<SignInAnswer> {
  const db = dbOf(ctx);
  const now = ctx.ports.clock.now();
  const { hash, pending } = input;
  const held = await pendingOf(db, heldKeyOf(hash), now);
  if (held === null || held.method !== "passkey_second" || !(await endPending(db, heldKeyOf(hash)))) throw new ApiFailure("not_allowed", "ask for new passkey options");
  const person = await personById(db, { organisationId: pending.organisationId, personId: pending.personId });
  if (person === null || !isActive(person)) throw new ApiFailure("not_allowed", "no access");
  const checked = await checkPasskeyAnswer(db, { env: ctx.env, person, held, raw: input.response, now });
  if (!checked.ok) throw new ApiFailure("not_allowed", checked.why);
  if (!(await endPending(db, hash))) throw new ApiFailure("not_allowed", "this sign-in has expired: start again");
  return openFor(ctx, db, person, pending.method, "passkey", { ip: pending.ip, device: pending.device, deviceHash: pending.deviceHash });
}
