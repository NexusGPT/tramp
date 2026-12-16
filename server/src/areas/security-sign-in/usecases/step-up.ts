import { randomInt } from "node:crypto";
import { generateAuthenticationOptions } from "@simplewebauthn/server";
import { dbOf, sessionOf } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { PASSKEY_CHALLENGE_SECONDS, SECOND_STEP_CODE_VALID_MINUTES } from "../constants.js";
import { signInDeps } from "../deps.js";
import type { Origin } from "../device.js";
import { checkPasskeyAnswer } from "../passkey-check.js";
import { openSecret, tokenHash } from "../secret-box.js";
import { holdStepUp, recordStepUp, stepUpKeyOf, stepUpRowOf } from "../step-up.js";
import { markAuthenticatorUsed, sealedSecretsOf } from "../stores/authenticator-store.js";
import { passkeysOf } from "../stores/passkey-store.js";
import { endPending, setPendingCode } from "../stores/pending-store.js";
import { isActive, personById } from "../stores/person-store.js";
import { totpMatches } from "../totp.js";
import { relyingParty } from "../webauthn.js";
import { checkCodeUnderLock } from "./code-lock.js";

type Answer = { provedAt: string; validUntil: string } | { sent: true } | { options: unknown };

/**
 * POST /v1/auth/step-up (stepUp, SEC-17): a fresh proof inside THIS session (step-up.ts). The rule: a
 * person with an authenticator app or a passkey proves with it (`authenticator` + code; `passkey`: a first call answers
 * the options, a second carries the answer); a person with neither proves with a fresh email code (`email_code`: a
 * first call sends it, a second carries it), never otherwise. Wrong codes count in the person's lock (H11).
 */
export async function stepUp(ctx: UseCaseContext, input: { kind: unknown; code: unknown; response: unknown; sessionToken: string | null; origin: Origin }): Promise<Answer> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const now = ctx.ports.clock.now();
  if (input.sessionToken === null) throw new ApiFailure("signed_out", "no bearer token on this call");
  const person = await personById(db, { organisationId: session.organisationId, personId: session.personId });
  if (person === null || !isActive(person)) throw new ApiFailure("signed_out", "the person of this session is gone");
  const scope = { organisationId: person.organisationId, personId: person.id };
  const base = { sessionToken: input.sessionToken, ...scope, where: input.origin, now };
  const where = { method: "step_up", ...input.origin };
  const apps = await sealedSecretsOf(db, scope);
  const keys = await passkeysOf(db, scope);
  const code = typeof input.code === "string" ? input.code.trim() : "";
  if (input.kind === "authenticator") {
    if (apps.length === 0) throw new ApiFailure("not_allowed", "you have no authenticator app");
    const secretKey = signInDeps().secretKey(ctx.env);
    await checkCodeUnderLock(db, person, where, "authenticator", now, async () => {
      const app = apps.find((a) => totpMatches(openSecret(secretKey, a.sealed), code, Date.parse(now)));
      if (app !== undefined) await markAuthenticatorUsed(db, app.id, now);
      return app !== undefined;
    });
    return recordStepUp(db, base);
  }
  if (input.kind === "passkey") {
    if (keys.length === 0) throw new ApiFailure("not_allowed", "you have no passkey");
    if (input.response === undefined) {
      const options = await generateAuthenticationOptions({ rpID: relyingParty(ctx.env).rpID, allowCredentials: keys.map((k) => ({ id: k.credentialId, transports: k.transports })), userVerification: "required" });
      const key = await holdStepUp(db, { ...base, row: "passkey", minutes: PASSKEY_CHALLENGE_SECONDS / 60 });
      await setPendingCode(db, key, { codeSha256: tokenHash(options.challenge), expiresAt: new Date(Date.parse(now) + PASSKEY_CHALLENGE_SECONDS * 1000).toISOString() });
      return { options };
    }
    const held = await stepUpRowOf(db, "passkey", input.sessionToken, person.id, now);
    if (held === null || !(await endPending(db, stepUpKeyOf("passkey", input.sessionToken)))) throw new ApiFailure("not_allowed", "ask for new passkey options");
    const checked = await checkPasskeyAnswer(db, { env: ctx.env, person, held, raw: input.response, now });
    if (!checked.ok) throw new ApiFailure("not_allowed", checked.why);
    return recordStepUp(db, base);
  }
  if (input.kind === "email_code") {
    if (apps.length > 0 || keys.length > 0) throw new ApiFailure("not_allowed", "use your authenticator app or your passkey");
    if (input.code === undefined) {
      const fresh = String(randomInt(0, 1_000_000)).padStart(6, "0");
      const key = await holdStepUp(db, { ...base, row: "email", minutes: SECOND_STEP_CODE_VALID_MINUTES });
      await setPendingCode(db, key, { codeSha256: tokenHash(fresh), expiresAt: new Date(Date.parse(now) + SECOND_STEP_CODE_VALID_MINUTES * 60_000).toISOString() });
      await ctx.ports.sender.sendCode({ to: person.email, code: fresh, purpose: "sign_in", organisationName: null });
      return { sent: true };
    }
    const held = await stepUpRowOf(db, "email", input.sessionToken, person.id, now);
    const right = held !== null && held.codeSha256 !== null && held.codeExpiresAt !== null && Date.parse(held.codeExpiresAt) > Date.parse(now) && tokenHash(code) === held.codeSha256;
    await checkCodeUnderLock(db, person, where, "email_code", now, async () => right);
    await endPending(db, stepUpKeyOf("email", input.sessionToken));
    return recordStepUp(db, base);
  }
  throw new ApiFailure("invalid", "kind is authenticator, passkey or email_code", { fields: [{ path: "/kind", problem: "authenticator, passkey or email_code" }] });
}
