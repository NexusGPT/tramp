import { dbOf, notFound, sessionOf } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { answerApproval, approvalIdFor, approvalOf, waitingApprovalsOf } from "../stores/approval-store.js";
import { endPending, markPhoneRefused, pendingHashesOf } from "../stores/pending-store.js";
import { isActive, personById } from "../stores/person-store.js";
import { openFor } from "./complete-sign-in.js";
import type { SignInAnswer } from "./complete-sign-in.js";
import { pendingOrRefuse } from "./second-step.js";

/**
 * GET /v1/auth/sign-in-approvals/{id} (getSignInApprovalState, pending auth): the computer asks how its iPhone
 * request stands. F3: only the ONE pending sign-in the approval was made for reads it (any other answers 404).
 * Approved: the session opens here, once (the pending sign-in ends first). Expired on the clock: "expired".
 */
export async function getSignInApprovalState(ctx: UseCaseContext, input: { id: string; pendingToken: unknown }): Promise<{ state: string } | (SignInAnswer & { state: "approved" })> {
  const db = dbOf(ctx);
  const now = ctx.ports.clock.now();
  const { hash, pending } = await pendingOrRefuse(db, input.pendingToken, now, "approval");
  const a = await approvalOf(db, input.id);
  if (a === null || a.id !== approvalIdFor(hash) || a.personId !== pending.personId) throw notFound();
  if (pending.method === "phone_refused") return { state: "refused" };
  if (a.state === "waiting" && Date.parse(a.expiresAt) <= Date.parse(now)) return { state: "expired" };
  if (a.state !== "approved") return { state: a.state };
  const person = await personById(db, { organisationId: pending.organisationId, personId: pending.personId });
  if (person === null || !isActive(person) || !(await endPending(db, hash))) throw new ApiFailure("not_allowed", "this sign-in has expired: start again");
  return { state: "approved", ...(await openFor(ctx, db, person, pending.method, "iphone", { ip: pending.ip, device: pending.device, deviceHash: pending.deviceHash })) };
}

/** GET /v1/me/sign-in-approvals (listMySignInApprovals, answer_sign_in): the signed-in person's waiting requests. */
export async function listMySignInApprovals(ctx: UseCaseContext): Promise<{ approvals: Array<{ id: string; choices: number[]; expiresAt: string }> }> {
  const session = sessionOf(ctx);
  const rows = await waitingApprovalsOf(dbOf(ctx), { organisationId: session.organisationId, personId: session.personId }, ctx.ports.clock.now());
  return { approvals: rows.map((a) => ({ id: a.id, choices: a.choices, expiresAt: a.expiresAt })) };
}

/**
 * POST /v1/me/sign-in-approvals/{id}/answer (answerPhoneApproval, SEC-20, H13): the right number approves; another of
 * the three, or "This was not me", refuses and ends the computer's pending sign-in; a number not among the three is
 * invalid. Another person's request is 404; an answered or expired one is 409.
 */
export async function answerPhoneApproval(ctx: UseCaseContext, input: { id: string; number: unknown; notMe: unknown }): Promise<{ id: string; state: "approved" | "refused" }> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const now = ctx.ports.clock.now();
  const a = await approvalOf(db, input.id);
  if (a === null || a.personId !== session.personId || a.organisationId !== session.organisationId) throw notFound();
  // A number that is not one of the three the iPhone showed is no pick at all: refused as invalid, the request stays.
  if (input.notMe !== true && !(typeof input.number === "number" && a.choices.includes(input.number))) {
    throw new ApiFailure("invalid", "answer one of the three numbers shown", { fields: [{ path: "/number", problem: `one of ${a.choices.join(", ")}` }] });
  }
  const state = input.notMe !== true && input.number === a.numberShown ? "approved" : "refused";
  if (!(await answerApproval(db, a.id, { state, now }))) throw new ApiFailure("conflict", "this request was already answered or has expired");
  // F3, SEC-20: "a wrong pick cancels the computer's sign-in": the pending sign-in the approval belongs to can no
  // longer be finished by any step (an app code, an emailed code); it only reports "refused" to the computer (N3).
  if (state === "refused") {
    for (const h of await pendingHashesOf(db, a.personId)) if (approvalIdFor(h) === a.id) await markPhoneRefused(db, h);
  }
  return { id: a.id, state };
}
