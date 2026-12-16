import { randomInt } from "node:crypto";
import { dbOf } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { SECOND_STEP_CODE_VALID_MINUTES } from "../constants.js";
import { tokenHash } from "../secret-box.js";
import { setPendingCode } from "../stores/pending-store.js";
import { personById } from "../stores/person-store.js";
import { readSecuritySetting } from "../stores/settings-store.js";
import { pendingOrRefuse } from "./second-step.js";

/**
 * POST /v1/auth/second-step/email (sendSecondStepCode, SEC-15): a 6-digit second-step code by email, valid
 * SECOND_STEP_CODE_VALID_MINUTES; only its hash is kept. Refused under strict two-step (SEC-18) and after an
 * email-code first step (the same factor twice never counts, second-step.ts emailCodeCounts). The code goes out
 * through version 1's sender port, whose default is the sink: nothing leaves the machine in a test.
 */
export async function sendSecondStepCode(ctx: UseCaseContext, input: { pendingToken: unknown }): Promise<{ sent: true }> {
  const db = dbOf(ctx);
  const now = ctx.ports.clock.now();
  const { hash, pending } = await pendingOrRefuse(db, input.pendingToken, now);
  if ((await readSecuritySetting(db, pending.organisationId)).strictTwoStep) {
    throw new ApiFailure("not_allowed", "strict two-step is on: use your authenticator app");
  }
  // F1: after an email-code first step, a second emailed code proves nothing new; it is never sent.
  if (pending.method === "email_code") throw new ApiFailure("not_allowed", "the email code was your first step: use your authenticator app");
  const person = await personById(db, { organisationId: pending.organisationId, personId: pending.personId });
  if (person === null) throw new ApiFailure("not_allowed", "no access");
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await setPendingCode(db, hash, { codeSha256: tokenHash(code), expiresAt: new Date(Date.parse(now) + SECOND_STEP_CODE_VALID_MINUTES * 60_000).toISOString() });
  await ctx.ports.sender.sendCode({ to: person.email, code, purpose: "sign_in", organisationName: null });
  return { sent: true };
}
