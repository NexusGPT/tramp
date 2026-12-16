// Protects docs/spec/receivables.md section 9, row 10: "An invoice leaves by Peppol without a tap".
/**
 * Row (area file): With "Send by Peppol" on, `sendInvoice` with no tap token answers `not_allowed` and the Peppol fake
 * records 0 calls. INV-39: the UBL file goes through the entity's provider after the same tap as the email.
 * Fails first on: the stub service (createInvoice, sendInvoice answer 501 not_built).
 * Fails on the built service if: the Peppol path skips the token check the email path does.
 * Positive control: the tapped send records 1 Peppol call. Reads the Peppol port's sink (handback until it exists).
 */
import { expect } from "vitest";
import { RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, arrangeCustomer, arrangeDraft, arrangeInvoicing, booksRig, callOp, errorCode, expectBuilt, expectStatus, people, portLog, reviewAndSend, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["createInvoice", "sendInvoice"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("inv10");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-070 INV-HR-10 with Send by Peppol on, a send with no tap token answers not_allowed and Peppol gets nothing", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["createInvoice", "sendInvoice"]);
  const { marc } = await people(rig);
  await arrangeInvoicing(rig, marc, { sendByPeppol: true, peppolProvider: "fake" });
  const inv = await arrangeDraft(rig, marc, await arrangeCustomer(rig, marc, "Cabinet Dufour SRL"));
  const before = (await portLog(rig, "peppol")).length;

  const a = await callOp(rig, "sendInvoice", { who: marc, params: { invoiceId: inv }, body: { mode: "now", to: ["accounts@cabinetdufoursrl.example"], cc: [], subject: "Invoice", body: "Attached." } });
  expect(a.status, `no token must be 403, answered ${a.status} ${a.text.slice(0, 200)}`).toBe(403);
  expect(errorCode(a), "not_allowed").toBe("not_allowed");
  expect((await portLog(rig, "peppol")).length - before, "the Peppol fake records 0 calls").toBe(0);

  expectStatus(await reviewAndSend(rig, marc, inv, "now"), 200, "control: the tapped send");
  expect((await portLog(rig, "peppol")).length - before, "control: the tapped send goes by Peppol once").toBe(1);
});
