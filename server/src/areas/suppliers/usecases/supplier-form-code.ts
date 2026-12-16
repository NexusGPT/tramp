import { randomInt } from "node:crypto";
import { ApiFailure } from "../../../ports/http.js";
import { SIGN_IN_CODE_VALID_MINUTES, SIGN_IN_RESEND_SECONDS } from "../../../usecases/request-code.js";
import { lockedUntilOf } from "../adapters/form-lockout.js";
import { setFormCode } from "../adapters/form-store.js";
import { messageAddresses } from "../adapters/request-store.js";
import { insertEvent } from "../adapters/supplier-events.js";
import { instantAfterMinutes, isPast } from "../domain/dates.js";
import type { OpenDeps } from "./deps.js";
import { formCodeHash, lockedFailure } from "./form-code-check.js";
import { linkGone, liveForm } from "./open-supplier-form.js";

/**
 * POST /v1/supplier-form/{token}/code (open route, SUP-25): a six-digit sign-in code to the address the request went
 * to, valid SIGN_IN_CODE_VALID_MINUTES (C15), from the entity's own mailbox. It is the one outside message that leaves
 * without a person's tap: the supplier asks for it on its own form (vendors.md section 7). The link is checked first
 * (an unknown, expired or replaced link answers the one not_found). A locked form gets no code, and a new code goes
 * at most once per SIGN_IN_RESEND_SECONDS: both answer `not_allowed` with when to try again. Only the code's hash is
 * kept; a new code replaces the previous one. The answer names no address and never the code.
 */
export async function supplierFormCode(d: OpenDeps, token: string): Promise<Record<string, unknown>> {
  const form = await liveForm(d, token);
  const now = d.ports.clock.now();
  const lockedUntil = await lockedUntilOf(d.db.pool, form.id);
  if (lockedUntil !== null && !isPast(lockedUntil, now)) throw lockedFailure(lockedUntil, now);
  if (form.codeSha256 !== null && form.codeExpiresAt !== null) {
    const nextAt = instantAfterMinutes(form.codeExpiresAt, SIGN_IN_RESEND_SECONDS / 60 - SIGN_IN_CODE_VALID_MINUTES);
    if (!isPast(nextAt, now)) {
      const seconds = Math.max(1, Math.ceil((new Date(nextAt).getTime() - new Date(now).getTime()) / 1000));
      throw new ApiFailure("not_allowed", "A code was sent less than a minute ago: wait before asking again.", { retryAfterSeconds: seconds });
    }
  }
  const message = await messageAddresses(d.db.pool, form.outsideMessageId);
  if (!message?.toAddress || !message.fromMailbox) throw linkGone();
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const expiresAt = instantAfterMinutes(now, SIGN_IN_CODE_VALID_MINUTES);
  await setFormCode(d.db.pool, form.id, formCodeHash(form.id, code), expiresAt);
  await insertEvent(d.db.pool, { organisationId: form.organisationId, personId: null, action: "supplier_form.code_sent", recordId: form.id, at: now });
  try {
    await d.ports.mail.send({
      from: message.fromMailbox,
      to: message.toAddress,
      subject: `${form.entityName}: your code`,
      body: `Your code for the form of ${form.entityName} is ${code}. It works for ${SIGN_IN_CODE_VALID_MINUTES} minutes.`,
      attachments: [],
    });
  } catch (error) {
    throw new ApiFailure("upstream_down", `the mailbox did not send the code: ${error instanceof Error ? error.message : String(error)}`);
  }
  return { sent: true, expiresAt };
}
