import { openSessionFor } from "../../../core/index.js";
import type { CoreDatabase } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { meOf } from "../../../usecases/open-session.js";
import { PENDING_SIGN_IN_MINUTES, SIGN_IN_APPROVAL_ROLES } from "../constants.js";
import { hasPhone } from "../stores/approval-store.js";
import { askPhone } from "./ask-phone.js";
import type { FirstStepMethod } from "../constants.js";
import type { Origin } from "../device.js";
import { needsSecondStep } from "../second-step-rule.js";
import { newToken, tokenHash } from "../secret-box.js";
import { listAuthenticators } from "../stores/authenticator-store.js";
import { passkeysOf } from "../stores/passkey-store.js";
import { deviceSeenBefore, trustOf } from "../stores/device-store.js";
import { addPending } from "../stores/pending-store.js";
import type { SignInPerson } from "../stores/person-store.js";
import { secondStepResetAt } from "../stores/person-store.js";
import { readSecuritySetting } from "../stores/settings-store.js";
import { recordSignIn } from "../stores/sign-in-store.js";
import type { SignInRecord } from "../stores/sign-in-store.js";
import { placed, riskSignalsOf } from "./risk-signal.js";
import { sendSignInAlert } from "./send-alert.js";

export type SecondStepKind = "authenticator" | "passkey" | "email_code" | "iphone";
export type SignInAnswer =
  | { token: string; expiresAt: string; me: unknown; deviceTrusted?: boolean }
  | { secondStep: SecondStepKind[]; pendingToken: string; signInApprovalId?: string; number?: number };

/** A refused attempt still leaves its sign_in row (Activity, and the risk signal of rule R11). */
export async function refuse(ctx: UseCaseContext, db: CoreDatabase, person: SignInPerson, method: string, origin: Origin, now: string, why: string): Promise<never> {
  await recordSignIn(db, { organisationId: person.organisationId, personId: person.id, method, secondStep: "none", ...(await placed(ctx, origin)), newDevice: false, result: "refused", at: now });
  throw new ApiFailure("not_allowed", why);
}

export type StepDecision = { open: true } | { open: false; secondStep: SecondStepKind[]; pendingToken: string; approval: { id: string; number: number } | null };

/**
 * After a first step that proved WHO signs in: does a second step follow (rule R11)? A second step hands out a pending
 * token (10 minutes) and opens nothing. The second step is always ANOTHER factor than the first: after the email
 * code, a second emailed code proves nothing new, so only an authenticator app or the iPhone counts; a person with
 * neither signs in on the email code alone, unless strict two-step asks "set up an authenticator to continue"
 * (SEC-18, R11). The iPhone approval is tied to this pending sign-in (askPhone).
 */
export async function decideAfterFirstStep(ctx: UseCaseContext, db: CoreDatabase, person: SignInPerson, method: FirstStepMethod, origin: Origin): Promise<StepDecision> {
  const now = ctx.ports.clock.now();
  const device = origin.deviceHash === null ? null : await trustOf(db, { organisationId: person.organisationId, personId: person.id, deviceHash: origin.deviceHash });
  const riskSignal = (await riskSignalsOf(ctx, db, person, origin, now)).length > 0;
  const resetAt = await secondStepResetAt(db, person.id);
  if (!needsSecondStep({ method, device, secondStepResetAt: resetAt, now, riskSignal })) return { open: true };
  const setting = await readSecuritySetting(db, person.organisationId);
  const apps = await listAuthenticators(db, { organisationId: person.organisationId, personId: person.id });
  const kinds: SecondStepKind[] = [];
  if (apps.length > 0) kinds.push("authenticator");
  // SEC-18: a passkey is a second step too, strict included, after any first step but a passkey
  if (method !== "passkey" && (await passkeysOf(db, { organisationId: person.organisationId, personId: person.id })).length > 0) kinds.push("passkey");
  if (!setting.strictTwoStep && method !== "email_code") kinds.push("email_code");
  // Section 6 and SEC-18: the iPhone approval is offered after every first step, the email code included, and
  // under strict two-step, to a person of SIGN_IN_APPROVAL_ROLES whose iPhone is registered.
  const phone = SIGN_IN_APPROVAL_ROLES.includes(person.roleKey) && (await hasPhone(db, person.id));
  if (phone) kinds.push("iphone");
  if (kinds.length === 0) {
    if (setting.strictTwoStep) return refuse(ctx, db, person, method, origin, now, "set up an authenticator to continue");
    return { open: true };
  }
  const pendingToken = newToken();
  const pendingHash = tokenHash(pendingToken);
  await addPending(db, pendingHash, {
    organisationId: person.organisationId,
    personId: person.id,
    method,
    deviceHash: origin.deviceHash,
    device: origin.device,
    ip: origin.ip,
    expiresAt: new Date(Date.parse(now) + PENDING_SIGN_IN_MINUTES * 60_000).toISOString(),
  });
  return { open: false, secondStep: kinds, pendingToken, approval: phone ? await askPhone(ctx, db, person, now, pendingHash) : null };
}


/** decideAfterFirstStep, then the session when no second step follows (Google, Microsoft, a passkey). */
export async function afterFirstStep(ctx: UseCaseContext, db: CoreDatabase, person: SignInPerson, method: FirstStepMethod, origin: Origin): Promise<SignInAnswer> {
  const d = await decideAfterFirstStep(ctx, db, person, method, origin);
  if (d.open) return openFor(ctx, db, person, method, "none", origin);
  return { secondStep: d.secondStep, pendingToken: d.pendingToken, ...(d.approval ? { signInApprovalId: d.approval.id, number: d.approval.number } : {}) };
}

/** The sign_in row of a sign-in that opens, and the alert when its device was never seen before (SEC-21). */
export async function recordOpened(ctx: UseCaseContext, db: CoreDatabase, person: SignInPerson, method: string, secondStep: SignInRecord["secondStep"], origin: Origin): Promise<void> {
  const now = ctx.ports.clock.now();
  const newDevice = origin.deviceHash === null || !(await deviceSeenBefore(db, { personId: person.id, deviceHash: origin.deviceHash }));
  const where = await placed(ctx, origin);
  const signInId = await recordSignIn(db, { organisationId: person.organisationId, personId: person.id, method, secondStep, ...where, newDevice, result: "ok", at: now });
  if (newDevice) {
    await sendSignInAlert(db, { organisationId: person.organisationId, personId: person.id, signInId, method, ...where, at: now, publicUrl: ctx.env.TRAMP_PUBLIC_URL ?? "http://localhost:3000" });
  }
}

/** Opens the session, writes the sign_in row, and alerts on a device never seen before (SEC-21). */
export async function openFor(
  ctx: UseCaseContext,
  db: CoreDatabase,
  person: SignInPerson,
  method: string,
  secondStep: SignInRecord["secondStep"],
  origin: Origin,
): Promise<SignInAnswer> {
  const opened = await openSessionFor(db, ctx.ports.clock, { email: person.email, name: person.name });
  if (opened === null) throw new ApiFailure("not_allowed", "no access");
  await recordOpened(ctx, db, person, method, secondStep, origin);
  return { token: opened.token, expiresAt: opened.expiresAt, me: await meOf(db, ctx.env, opened.personId) };
}
