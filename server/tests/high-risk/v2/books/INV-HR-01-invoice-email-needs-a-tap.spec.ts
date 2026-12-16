// Protects docs/spec/receivables.md section 9, row 1: "An invoice email leaves without a tap".
/**
 * Row (area file): `POST /v1/invoices/{AUR-2026-0042's id}/send` with no tap token answers `not_allowed` and the mail
 * sink holds 0 messages. Spine 10: no email reaches a customer without a person's tap (C17 token).
 * Fails first on: the stub service (createInvoice, reviewInvoice, sendInvoice answer 501 not_built).
 * Fails on the built service if: the send accepts a missing or empty token.
 * Positive control: with the review's token the same send answers 200 and the sink holds 1 message.
 */
import { expect } from "vitest";
import { RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, arrangeCustomer, arrangeDraft, arrangeInvoicing, booksRig, callOp, errorCode, expectBuilt, expectStatus, mailSent, people, reviewAndSend, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["createInvoice", "reviewInvoice", "sendInvoice"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("inv01");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-061 INV-HR-01 an invoice send without a tap token answers not_allowed and nothing leaves", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["createInvoice", "reviewInvoice", "sendInvoice"]);
  const { marc } = await people(rig);
  await arrangeInvoicing(rig, marc);
  const inv = await arrangeDraft(rig, marc, await arrangeCustomer(rig, marc, "Cabinet Dufour SRL"));
  const before = (await mailSent(rig)).length;

  for (const tapToken of [undefined, ""]) {
    const a = await callOp(rig, "sendInvoice", { who: marc, params: { invoiceId: inv }, body: { ...(tapToken === undefined ? {} : { tapToken }), mode: "now", to: ["accounts@cabinetdufoursrl.example"], cc: [], subject: "Invoice", body: "Attached." } });
    expect(a.status, `a send with ${tapToken === undefined ? "no" : "an empty"} token must be 403, answered ${a.status} ${a.text.slice(0, 200)}`).toBe(403);
    expect(errorCode(a), "not_allowed").toBe("not_allowed");
  }
  expect((await mailSent(rig)).length - before, "the sink holds 0 new messages").toBe(0);

  expectStatus(await reviewAndSend(rig, marc, inv, "now"), 200, "control: the reviewed send with its token");
  expect((await mailSent(rig)).length - before, "control: the tapped send reaches the sink, once").toBe(1);
});
