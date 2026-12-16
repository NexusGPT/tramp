import { appendEvent, dbOf, sessionOf } from "../../core/index.js";
import type { CoreDatabase } from "../../core/index.js";
import { bearerToken } from "../../core/session.js";
import { ApiFailure } from "../../ports/http.js";
import type { UseCaseContext } from "../../ports/index.js";
import { STEP_UP_MINUTES } from "./constants.js";
import { tokenHash } from "./secret-box.js";
import { addPending, endPending, pendingOf } from "./stores/pending-store.js";
import type { PendingRow } from "./stores/pending-store.js";

/**
 * SEC-17 step-up, bound to ONE session: a proof given in a session lets THAT session add an authenticator app or a
 * passkey for STEP_UP_MINUTES; another session of the same person (a stolen one) has none. The proof, and the code or
 * challenge a step-up is waiting for, are pending_sign_in rows keyed by the session token's hash (never by a token
 * handed out; their methods are in PASSKEY_CEREMONIES, so none of them answers a second step).
 */
export type StepUpRow = "proof" | "email" | "passkey";
export const stepUpKeyOf = (row: StepUpRow, sessionToken: string): string => tokenHash(`step-up-${row}:${tokenHash(sessionToken)}`);
const METHOD: Record<StepUpRow, string> = { proof: "step_up_proof", email: "step_up_email", passkey: "step_up_passkey" };

/** Holds a step-up row (one per session and kind: a new one replaces the old) for `minutes`. */
export async function holdStepUp(
  db: CoreDatabase,
  input: { row: StepUpRow; sessionToken: string; organisationId: string; personId: string; where: Pick<PendingRow, "ip" | "device" | "deviceHash">; now: string; minutes: number },
): Promise<string> {
  const key = stepUpKeyOf(input.row, input.sessionToken);
  await endPending(db, key);
  const expiresAt = new Date(Date.parse(input.now) + input.minutes * 60_000).toISOString();
  await addPending(db, key, { organisationId: input.organisationId, personId: input.personId, method: METHOD[input.row], ...input.where, expiresAt });
  return key;
}

/** The step-up row a session holds, still valid, of this person; null otherwise. */
export async function stepUpRowOf(db: CoreDatabase, row: StepUpRow, sessionToken: string, personId: string, now: string): Promise<PendingRow | null> {
  const held = await pendingOf(db, stepUpKeyOf(row, sessionToken), now);
  return held !== null && held.method === METHOD[row] && held.personId === personId ? held : null;
}

/** Files the proof for this session (STEP_UP_MINUTES) and the "auth.stepped_up" event other areas read. */
export async function recordStepUp(
  db: CoreDatabase,
  input: { sessionToken: string; organisationId: string; personId: string; where: Pick<PendingRow, "ip" | "device" | "deviceHash">; now: string },
): Promise<{ provedAt: string; validUntil: string }> {
  await holdStepUp(db, { ...input, row: "proof", minutes: STEP_UP_MINUTES });
  await appendEvent(db, { organisationId: input.organisationId, personId: input.personId, action: "auth.stepped_up", recordId: input.personId, at: input.now });
  return { provedAt: input.now, validUntil: new Date(Date.parse(input.now) + STEP_UP_MINUTES * 60_000).toISOString() };
}

/** The guard of a sensitive change: this session proved it is the person within STEP_UP_MINUTES. */
export async function requireStepUp(db: CoreDatabase, input: { sessionToken: string | null; personId: string; now: string }): Promise<void> {
  const proof = input.sessionToken === null ? null : await stepUpRowOf(db, "proof", input.sessionToken, input.personId, input.now);
  if (proof === null) {
    throw new ApiFailure("not_allowed", `step-up needed: prove it is you again (POST /v1/auth/step-up) within ${STEP_UP_MINUTES} minutes before this change`);
  }
}

/**
 * THE session-bound step-up check for every area (SEC-17): call it first in a route handler of a "session + step-up"
 * action, with the request's Authorization header. Throws `not_allowed` ("step-up needed ...") unless THIS session
 * gave a proof (POST /v1/auth/step-up) within STEP_UP_MINUTES; a proof of another session of the same person does
 * not count. Example: `await requireFreshStepUp(ctxOf(q), q.headers.authorization);`
 */
export async function requireFreshStepUp(ctx: UseCaseContext, authorization: string | undefined): Promise<void> {
  const session = sessionOf(ctx);
  await requireStepUp(dbOf(ctx), { sessionToken: bearerToken(authorization), personId: session.personId, now: ctx.ports.clock.now() });
}
