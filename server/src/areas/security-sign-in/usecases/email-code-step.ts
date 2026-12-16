import { dbOf } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { SignInDecision, SignInStep } from "../../../ports/v2/registries.js";
import { deviceNameOf } from "../device.js";
import { tokenHash } from "../secret-box.js";
import { isActive, personOfProvenId } from "../stores/person-store.js";
import { decideAfterFirstStep, recordOpened } from "./complete-sign-in.js";

/**
 * The sign-in step the core asks after the email code (registerSignInStep, SEC-16). It answers "open" or a second
 * step with its pending token, which POST /v1/auth/second-step finishes. On "open" it writes the sign_in row and the
 * alert of a new device FIRST (the core opens the session right after; a session that then fails to open leaves an
 * ok row with no session, which the alert's "This was not me" link still covers).
 */
export const emailCodeStep: SignInStep = {
  async decide({ ctx, personId, deviceToken, ip, userAgent, country, network }): Promise<SignInDecision> {
    const db = dbOf(ctx);
    const person = await personOfProvenId(db, personId);
    if (person === null || !isActive(person)) throw new ApiFailure("not_allowed", "no access");
    // F6: the email code records the request's IP, browser, country and network like every other method.
    const device = userAgent ? deviceNameOf(userAgent) : "email code sign-in";
    const origin = { ip: ip ?? "unknown", device, deviceHash: deviceToken === null ? null : tokenHash(deviceToken), country: country ?? null, network: network ?? null };
    const d = await decideAfterFirstStep(ctx, db, person, "email_code", origin);
    if (!d.open) return { kind: "second_step", pendingToken: d.pendingToken, methods: d.secondStep, ...(d.approval ? { approval: d.approval } : {}) };
    await recordOpened(ctx, db, person, "email_code", "none", origin);
    return { kind: "open" };
  },
};
