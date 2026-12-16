// Protects docs/spec/receivables.md section 9, row 14: "A paid invoice voided".
/**
 * Row (area file): `voidInvoice` on AUR-2026-0031 after €1,210.00 is applied answers `conflict`.
 * Fails first on: the stub service (sendInvoice, recordPayment, voidInvoice answer 501 not_built).
 * Fails on the built service if: void reads only the state word and not the applied money.
 * Positive control: void on an open invoice with nothing applied answers 200.
 */
import { expect } from "vitest";
import { RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, arrangeCustomer, arrangeDraft, arrangeInvoicing, booksRig, callOp, errorCode, eur, expectBuilt, expectStatus, invoiceRow, people, reviewAndSend, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["sendInvoice", "recordPayment", "voidInvoice"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("inv14");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-074 INV-HR-14 an invoice with €1,210.00 applied cannot be voided: conflict", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["sendInvoice", "recordPayment", "voidInvoice"]);
  const { marc } = await people(rig);
  await arrangeInvoicing(rig, marc);
  const dufour = await arrangeCustomer(rig, marc, "Cabinet Dufour SRL");
  const paidInv = await arrangeDraft(rig, marc, dufour);
  const openInv = await arrangeDraft(rig, marc, dufour);
  for (const id of [paidInv, openInv]) expectStatus(await reviewAndSend(rig, marc, id, "finalise_only"), 200, "finalise");
  expectStatus(await callOp(rig, "recordPayment", { who: marc, body: { customerId: dufour.customerId, amount: eur(121000), date: "2026-11-20", invoiceId: paidInv, note: "Transfer received" } }), 200, "€1,210.00 applied");

  const a = await callOp(rig, "voidInvoice", { who: marc, params: { invoiceId: paidInv }, body: { reason: "Books money test" } });
  expect(a.status, `void of a paid invoice must be 409, answered ${a.status} ${a.text.slice(0, 200)}`).toBe(409);
  expect(errorCode(a), "conflict").toBe("conflict");
  expect(invoiceRow(rig, paidInv).state, "the invoice stays paid").toBe("paid");

  expectStatus(await callOp(rig, "voidInvoice", { who: marc, params: { invoiceId: openInv }, body: { reason: "Books money test" } }), 200, "control: an open invoice voids");
  expect(invoiceRow(rig, openInv).state, "control: void").toBe("void");
});
