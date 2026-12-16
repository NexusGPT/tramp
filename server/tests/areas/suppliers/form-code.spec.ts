/**
 * The supplier form's sign-in code (vendors.md SUP-25 and the answerSupplierForm row: "code when sign-in is on",
 * `not_allowed` on a wrong code, "lockout as C13"). Until the "Suppliers sign in" setting has a store the setting is
 * ON: the form opens and answers only with the right code. Five wrong codes (C13) lock the form for 15 minutes (C14);
 * a new code is sent at most once a minute. Independent read, plan-v2/review-svc-suppliers-tests.md, promise 3.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { call, done, refused, SEED, signInMarc } from "../../high-risk/v2/payables/kit.js";
import type { SignedIn } from "../../high-risk/v2/payables/kit.js";
import { RIG_TIMEOUT_MS } from "../../high-risk/rig.js";
import { formCode, sendForm, sinkMessages } from "./forms.js";
import { cell, startSupRig } from "./setup.js";
import type { SupRig } from "./setup.js";

let t: SupRig;
let marc: SignedIn;
beforeAll(async () => {
  t = await startSupRig({ name: "sup-form-code" });
  marc = await signInMarc(t.rig);
}, RIG_TIMEOUT_MS);
afterAll(async () => t?.close());

const ACCOUNT = { iban: "BE68 5390 0754 7034", holderName: "Delvaux Transport & Logistique BVBA" };
const open = (token: string, code?: string) => call(t.rig, null, "openSupplierForm", { params: { token }, ...(code ? { query: { code } } : {}) });
const answer = (token: string, code?: string) => call(t.rig, null, "answerSupplierForm", { params: { token }, body: { bankAccount: ACCOUNT, ...(code ? { code } : {}) } });
const changesNaming = (digits: string) => Number(cell(t.rig, `SELECT count(*) FROM supplier_change WHERE fields::text LIKE '%${digits}%'`));
const wrongOf = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, "0");

describe("the supplier form's sign-in code", () => {
  it("CODE-1 the form opens and answers only with the right code; the code goes to the supplier's address, never into an answer", async () => {
    const { token } = await sendForm(t.rig, marc, ["bank_details"]);
    refused(await open(token), "not_allowed", "open without a code");
    refused(await answer(token), "not_allowed", "answer without a code");
    expect(changesNaming("7034"), "no change written without a code").toBe(0);
    const { code, mail, answer: asked } = await formCode(t.rig, token);
    expect(mail.to, "the code goes to the address the request went to").toBe(cell(t.rig, `SELECT email FROM supplier WHERE id = '${SEED.supplier.delvaux}'`));
    expect(mail.from, "from the entity's own mailbox").toBe(cell(t.rig, `SELECT mailbox FROM entity WHERE id = '${SEED.aurore}'`));
    expect(asked.text, "the code is never in an answer").not.toContain(code);
    expect(cell(t.rig, `SELECT count(*) FROM supplier_form WHERE code_sha256 LIKE '%${code}%'`), "only a hash is kept").toBe("0");
    refused(await open(token, wrongOf(code)), "not_allowed", "open with a wrong code");
    refused(await answer(token, wrongOf(code)), "not_allowed", "answer with a wrong code");
    expect(changesNaming("7034"), "no change written with a wrong code").toBe(0);
    done(await open(token, code), "openSupplierForm", "control: the right code opens the form");
    done(await answer(token, code), "answerSupplierForm", "control: the right code answers");
    expect(changesNaming("7034"), "control: one pending change").toBe(1);
    refused(await open(token, code), "not_found", "an answered link opens no more");
  });

  it("CODE-2 the fifth wrong code locks the form: the right code is then refused and no new code is sent", async () => {
    const { token } = await sendForm(t.rig, marc, ["bank_details"], SEED.supplier.elec);
    const { code } = await formCode(t.rig, token);
    for (let i = 0; i < 4; i++) refused(await open(token, wrongOf(code)), "not_allowed", `wrong code ${i + 1}`);
    done(await open(token, code), "openSupplierForm", "control: after four wrong codes the right one still opens");
    for (let i = 0; i < 5; i++) refused(await open(token, wrongOf(code)), "not_allowed", `wrong code ${i + 1} after the reset`);
    const locked = await open(token, code);
    refused(locked, "not_allowed", "the right code while locked");
    expect(locked.text, "says it is locked").toContain("locked");
    const before = sinkMessages(t.rig).length;
    refused(await call(t.rig, null, "supplierFormCode", { params: { token } }), "not_allowed", "a new code while locked");
    expect(sinkMessages(t.rig).length, "no code mail while locked").toBe(before);
  });

  it("CODE-3 a second code request within a minute is refused and sends nothing", async () => {
    const { token } = await sendForm(t.rig, marc, ["bank_details"], SEED.supplier.garage);
    await formCode(t.rig, token);
    const before = sinkMessages(t.rig).length;
    refused(await call(t.rig, null, "supplierFormCode", { params: { token } }), "not_allowed", "a second code at once");
    expect(sinkMessages(t.rig).length, "no second mail").toBe(before);
  });

  it("CODE-5 an expired link cannot answer even with a live code, and writes nothing", async () => {
    const { token } = await sendForm(t.rig, marc, ["bank_details"], SEED.supplier.brasserie);
    const { code } = await formCode(t.rig, token);
    // the service clock is the demo's 17 Nov 2026: the link ends the day before, while its row still says `sent`
    t.rig.sql(`UPDATE supplier_form SET expires_at = '2026-11-16T12:00:00+01:00' WHERE state IN ('sent', 'opened') AND supplier_id = '${SEED.supplier.brasserie}'`);
    const before = changesNaming("7034");
    refused(await answer(token, code), "not_found", "the expired link answers");
    expect(changesNaming("7034"), "nothing written").toBe(before);
  });

  it("CODE-4 a replaced link cannot answer even with its code, and writes nothing", async () => {
    const first = await sendForm(t.rig, marc, ["bank_details"]);
    const { code } = await formCode(t.rig, first.token);
    await sendForm(t.rig, marc, ["bank_details"]);
    const before = changesNaming("7034");
    refused(await answer(first.token, code), "not_found", "the replaced link answers");
    expect(changesNaming("7034"), "nothing written").toBe(before);
  });
});
