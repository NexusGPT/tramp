// Protects docs/spec/receivables.md section 9, row 3: "A used tap token sends twice".
/**
 * Row (area file): Sending AUR-2026-0042 twice with the same token: the second answers `not_allowed`; the sink holds
 * 1 message. C17: one token per reviewed message, one use.
 * Fails first on: the stub service (reviewInvoice, sendInvoice, resendInvoice answer 501 not_built).
 * Fails on the built service if: the token is checked but not spent in the send's own transaction.
 * Positive control: the first send with the token answers 200 and reaches the sink.
 */
import { expect } from "vitest";
import { RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, arrangeCustomer, arrangeDraft, arrangeInvoicing, booksRig, callOp, errorCode, expectBuilt, expectStatus, mailSent, people, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["reviewInvoice", "sendInvoice", "resendInvoice"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("inv03");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-063 INV-HR-03 a tap token sends once: the second send with it answers not_allowed", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["reviewInvoice", "sendInvoice", "resendInvoice"]);
  const { marc } = await people(rig);
  await arrangeInvoicing(rig, marc);
  const inv = await arrangeDraft(rig, marc, await arrangeCustomer(rig, marc, "Cabinet Dufour SRL"));
  const review = await callOp(rig, "reviewInvoice", { who: marc, params: { invoiceId: inv } });
  expectStatus(review, 200, "review");
  const tapToken = (review.body as { tapToken: string }).tapToken;
  const body = { tapToken, mode: "now", to: ["accounts@cabinetdufoursrl.example"], cc: [], subject: "Invoice", body: "Attached." };
  const before = (await mailSent(rig)).length;

  expectStatus(await callOp(rig, "sendInvoice", { who: marc, params: { invoiceId: inv }, body }), 200, "control: the first send");
  const again = await callOp(rig, "sendInvoice", { who: marc, params: { invoiceId: inv }, body });
  expect(errorCode(again), `the second send with the same token: not_allowed (answered ${again.status})`).toBe("not_allowed");
  const resend = await callOp(rig, "resendInvoice", { who: marc, params: { invoiceId: inv }, body: { tapToken, edits: {} } });
  expect(errorCode(resend), `a resend with the spent token: not_allowed (answered ${resend.status})`).toBe("not_allowed");
  expect((await mailSent(rig)).length - before, "the sink holds 1 message").toBe(1);
});
