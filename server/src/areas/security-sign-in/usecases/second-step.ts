import { dbOf } from "../../../core/index.js";
import type { CoreDatabase } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { TRUST_DEVICE_DAYS } from "../constants.js";
import { signInDeps } from "../deps.js";
import { openSecret, tokenHash } from "../secret-box.js";
import { totpMatches } from "../totp.js";
import { markAuthenticatorUsed, sealedSecretsOf } from "../stores/authenticator-store.js";
import { trustDevice } from "../stores/device-store.js";
import { endPending, pendingOf } from "../stores/pending-store.js";
import type { PendingRow } from "../stores/pending-store.js";
import { isActive, personById } from "../stores/person-store.js";
import { readSecuritySetting } from "../stores/settings-store.js";
import { checkCodeUnderLock } from "./code-lock.js";
import { openFor } from "./complete-sign-in.js";
import type { SignInAnswer } from "./complete-sign-in.js";
import { PASSKEY_CEREMONIES } from "../webauthn.js";

/**
 * The pending sign-in of a token, or not_allowed. A passkey ceremony's pending sign-in holds a PUBLIC challenge in
 * code_sha256: it answers only the passkey routes ("passkey"), never a second step, a code or the iPhone.
 */
export async function pendingOrRefuse(db: CoreDatabase, pendingToken: unknown, now: string, ceremony: "second_step" | "passkey" | "approval" = "second_step"): Promise<{ hash: string; pending: PendingRow }> {
  if (typeof pendingToken !== "string" || pendingToken.length < 16) throw new ApiFailure("not_allowed", "this sign-in has expired: start again");
  const hash = tokenHash(pendingToken);
  const pending = await pendingOf(db, hash, now);
  // The iPhone's state route also reads a sign-in refused on the iPhone, to answer "refused" (N3).
  const usable = PASSKEY_CEREMONIES.includes(pending?.method ?? "") ? ceremony === "passkey" || (ceremony === "approval" && pending?.method === "phone_refused") : ceremony !== "passkey";
  if (pending === null || !usable) throw new ApiFailure("not_allowed", "this sign-in has expired: start again");
  return { hash, pending };
}

/**
 * F1, SEC-18: the emailed code is a second step only after ANOTHER first step (Google, Microsoft, a passkey) and never
 * under strict two-step. After the email code, the mailbox already proved the first step: it proves nothing again.
 */
export function emailCodeCounts(pending: PendingRow, strictTwoStep: boolean): boolean {
  return pending.method !== "email_code" && !strictTwoStep;
}

async function codeIsRight(db: CoreDatabase, key: Buffer, pending: PendingRow, kind: unknown, code: string, now: string): Promise<boolean> {
  if (kind === "email_code") {
    if (!emailCodeCounts(pending, (await readSecuritySetting(db, pending.organisationId)).strictTwoStep)) return false;
    return pending.codeSha256 !== null && pending.codeExpiresAt !== null && Date.parse(pending.codeExpiresAt) > Date.parse(now) && tokenHash(code) === pending.codeSha256;
  }
  if (kind !== "authenticator") return false;
  for (const app of await sealedSecretsOf(db, { organisationId: pending.organisationId, personId: pending.personId })) {
    if (totpMatches(openSecret(key, app.sealed), code, Date.parse(now))) {
      await markAuthenticatorUsed(db, app.id, now);
      return true;
    }
  }
  return false;
}

/**
 * POST /v1/auth/second-step (secondStep, SEC-15 and SEC-16): the code of an authenticator app or of the emailed
 * second-step code. A wrong code is a refused try (it counts for the risk signal); the fifth within
 * SIGN_IN_LOCK_MINUTES locks the PERSON for SIGN_IN_LOCK_MINUTES (H11, code-lock.ts). The right code opens the session
 * once; "Trust this device" keeps the device trusted for TRUST_DEVICE_DAYS.
 */
export async function secondStep(ctx: UseCaseContext, input: { pendingToken: unknown; kind: unknown; code: unknown; trustDevice: unknown }): Promise<SignInAnswer> {
  const db = dbOf(ctx);
  const now = ctx.ports.clock.now();
  const { hash, pending } = await pendingOrRefuse(db, input.pendingToken, now);
  const person = await personById(db, { organisationId: pending.organisationId, personId: pending.personId });
  if (person === null || !isActive(person)) throw new ApiFailure("not_allowed", "no access");
  const code = typeof input.code === "string" ? input.code.trim() : "";
  const kind = input.kind === "email_code" ? "email_code" : "authenticator";
  await checkCodeUnderLock(db, person, pending, kind, now, () => codeIsRight(db, signInDeps().secretKey(ctx.env), pending, input.kind, code, now));
  if (!(await endPending(db, hash))) throw new ApiFailure("not_allowed", "this sign-in has expired: start again");
  let trusted = false;
  if (input.trustDevice === true && pending.deviceHash !== null) {
    const until = new Date(Date.parse(now) + TRUST_DEVICE_DAYS * 86_400_000).toISOString();
    await trustDevice(db, { organisationId: person.organisationId, personId: person.id, deviceHash: pending.deviceHash, name: pending.device, now, until });
    trusted = true;
  }
  const answer = await openFor(ctx, db, person, pending.method, kind, { ip: pending.ip, device: pending.device, deviceHash: pending.deviceHash });
  return "token" in answer ? { ...answer, deviceTrusted: trusted } : answer;
}
