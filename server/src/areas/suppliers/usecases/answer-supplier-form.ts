import { ApiFailure } from "../../../ports/http.js";
import { insertChange } from "../adapters/change-store.js";
import { contactsOf, insertContact } from "../adapters/contact-store.js";
import { setFormCode, setFormState } from "../adapters/form-store.js";
import { newV2Id, parseOr400 } from "../domain/basics.js";
import { FormAnswerBody } from "../domain/schemas.js";
import { logEvent } from "./deps.js";
import type { OpenDeps } from "./deps.js";
import { withFormCode } from "./form-code-check.js";
import { linkGone, liveForm } from "./open-supplier-form.js";
import { proposeAccount } from "./propose-account.js";

const BANK_ASKS = ["bank_account", "bank_details"];

/**
 * POST /v1/supplier-form/{token} (open route, SUP-26, SUP-28, HR-SUP-02): the supplier's answer. Each answered
 * detail is held as a PENDING change (source `form`, no requester): a new IBAN is never live, never on Pay and never
 * on a bill until a person approves its change. Only what the form asked is accepted, and only with the right
 * sign-in code (form-code-check.ts), checked before anything is written. The link is then `answered`, its code is
 * dropped, and it opens no more.
 */
export async function answerSupplierForm(d: OpenDeps, token: string, body: unknown): Promise<Record<string, unknown>> {
  const b = parseOr400(FormAnswerBody, body);
  const form = await liveForm(d, token);
  const asked = (x: string[]) => form.asks.some((a) => x.includes(a));
  const { organisationId, supplierId } = form;
  const changes: string[] = [];
  await withFormCode(d.db.pool, form, b.code, d.ports.clock.now(), async (tx) => {
    // what the form asked is told only to a caller with the right code
    if (b.bankAccount && !asked(BANK_ASKS)) throw new ApiFailure("invalid", "this form did not ask for a bank account");
    if (b.taxDetails && !asked(["tax_details"])) throw new ApiFailure("invalid", "this form did not ask for tax details");
    if (!(await setFormState(tx, form.id, ["sent", "opened"], "answered"))) throw linkGone();
    await setFormCode(tx, form.id, null, null);
    if (b.bankAccount) {
      const a = b.bankAccount;
      changes.push((await proposeAccount(tx, { organisationId, supplierId, iban: a.iban, holderName: a.holderName ?? null, bic: a.bic ?? null, source: "form", requestedBy: null })).changeId);
    }
    if (b.taxDetails) {
      const id = newV2Id("sch");
      await insertChange(tx, { id, organisationId, supplierId, kind: "edit", fields: [{ field: "vatNumber", old: null, new: b.taxDetails.vatNumber }], source: "form", requestedBy: null, state: "pending" });
      changes.push(id);
    }
    if (b.contact && !(await contactsOf(tx, organisationId, supplierId)).some((c) => c.email === b.contact?.email)) {
      await insertContact(tx, { id: newV2Id("spc"), organisationId, supplierId, name: b.contact.name ?? null, email: b.contact.email, phone: null, isDefault: false, source: "form", learnedFromId: form.id, confirmed: false });
    }
    await setFormState(tx, form.id, ["answered"], "answered", changes[0] ?? null);
  });
  await logEvent(d.db, { organisationId, personId: null, action: "answerSupplierForm", recordId: form.id, at: d.ports.clock.now(), detail: { changes: changes.join(",") } });
  return { state: "answered", message: "Thank you. The company checks your details before using them." };
}
