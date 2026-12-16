// Protects docs/spec/receivables.md section 9, row 15: "A write-off above the balance".
/**
 * Row (area file): Writing off €1,210.01 on an open amount of €1,210.00 answers `invalid`.
 * Fails first on: the stub service (sendInvoice, writeOffInvoice answer 501 not_built).
 * Fails on the built service if: the amount is compared after rounding, or not at all.
 * Positive control: €1,210.00 (the whole balance) writes off with 200 and leaves 0 open.
 */
import { expect } from "vitest";
import { RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, arrangeCustomer, arrangeDraft, arrangeInvoicing, booksRig, callOp, errorCode, eur, expectBuilt, expectStatus, invoiceRow, people, reviewAndSend, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["sendInvoice", "writeOffInvoice"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("inv15");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-075 INV-HR-15 a write-off one cent above the open amount answers invalid", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["sendInvoice", "writeOffInvoice"]);
  const { marc } = await people(rig);
  await arrangeInvoicing(rig, marc);
  const inv = await arrangeDraft(rig, marc, await arrangeCustomer(rig, marc, "Cabinet Dufour SRL"));
  expectStatus(await reviewAndSend(rig, marc, inv, "finalise_only"), 200, "finalise");

  const a = await callOp(rig, "writeOffInvoice", { who: marc, params: { invoiceId: inv }, body: { amount: eur(121001), reason: "Uncollectable", date: "2026-11-20" } });
  expect(a.status, `must be 400, answered ${a.status} ${a.text.slice(0, 200)}`).toBe(400);
  expect(errorCode(a), "invalid").toBe("invalid");
  expect(invoiceRow(rig, inv).open, "the open amount is unchanged").toBe(121000);

  expectStatus(await callOp(rig, "writeOffInvoice", { who: marc, params: { invoiceId: inv }, body: { amount: eur(121000), reason: "Uncollectable", date: "2026-11-20" } }), 200, "control: the whole balance");
  expect(invoiceRow(rig, inv).open, "control: nothing left open").toBe(0);
});
