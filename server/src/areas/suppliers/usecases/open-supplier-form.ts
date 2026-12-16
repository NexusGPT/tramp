import { ApiFailure } from "../../../ports/http.js";
import { formByHash, setFormState } from "../adapters/form-store.js";
import type { FormRow } from "../adapters/form-store.js";
import { parseOr400, sha256 } from "../domain/basics.js";
import { isPast } from "../domain/dates.js";
import { FormOpenQuery } from "../domain/schemas.js";
import type { OpenDeps } from "./deps.js";
import { withFormCode } from "./form-code-check.js";

/**
 * ONE answer for every link that does not open a form: unknown, expired, replaced by a resend, or answered. Its body
 * is identical whatever the cause (HR-SUP-09), so a link reveals nothing; the page shows its words (SUP-24).
 */
export function linkGone(): ApiFailure {
  return new ApiFailure("not_found", "This link has expired. Ask the company for a new one.");
}

/** The form of a live link (sent or opened, before its end), else the one not_found. Marks a past-end form `expired`. */
export async function liveForm(d: OpenDeps, token: string): Promise<FormRow> {
  const form = await formByHash(d.db.pool, sha256(token));
  if (form === null || (form.state !== "sent" && form.state !== "opened")) throw linkGone();
  if (isPast(form.expiresAt, d.ports.clock.now())) {
    await setFormState(d.db.pool, form.id, ["sent", "opened"], "expired");
    throw linkGone();
  }
  return form;
}

/**
 * GET /v1/supplier-form/{token} (open route, SUP-25, HR-SUP-09): the entity's name, what is asked and the end date,
 * NOTHING else of the customer (no amount, person, bill, other supplier or IBAN), and only with the right sign-in
 * code in `?code=` (form-code-check.ts: no code, a wrong one or a locked form answers `not_allowed`). The first open
 * marks it `opened`; the code stays usable for the answer.
 */
export async function openSupplierForm(d: OpenDeps, token: string, query: unknown): Promise<Record<string, unknown>> {
  const q = parseOr400(FormOpenQuery, query);
  const form = await liveForm(d, token);
  await withFormCode(d.db.pool, form, q.code, d.ports.clock.now(), async (tx) => {
    if (form.state === "sent") await setFormState(tx, form.id, ["sent"], "opened");
  });
  return { form: { entityName: form.entityName, asks: form.asks, endsAt: form.expiresAt } };
}
