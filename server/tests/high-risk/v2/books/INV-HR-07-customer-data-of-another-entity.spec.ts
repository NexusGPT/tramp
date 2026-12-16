// Protects docs/spec/receivables.md section 9, row 7: "Another entity's customer data shown".
/**
 * Row (area file): A member scoped to Lumen calling `GET /v1/invoices/{AUR-2026-0042's id}` and
 * `GET /v1/customers/{Verhaegen's id}` gets `not_found` for both.
 * Fails first on: the stub service (getInvoice, getCustomer answer 501 not_built).
 * Fails on the built service if: an invoice or a customer is looked up by organisation only. (The contract's invoice
 * and customer records carry no entity_id, though receivables.md section 5 says every record does: see the handoff.)
 * Positive controls: Marc reads both (200).
 */

import { RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, arrangeCustomer, arrangeDraft, arrangeInvoicing, booksRig, callOp, expectBuilt, expectSameAsMissing, expectStatus, missingId, people, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["getInvoice", "getCustomer"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("inv07");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-067 INV-HR-07 a member of Lumen gets not_found for an Aurore invoice and an Aurore customer", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["getInvoice", "getCustomer"]);
  const { marc, sofia } = await people(rig);
  await arrangeInvoicing(rig, marc);
  const verhaegen = await arrangeCustomer(rig, marc, "Atelier Verhaegen SRL");
  const inv = await arrangeDraft(rig, marc, verhaegen);
  expectStatus(await callOp(rig, "getInvoice", { who: marc, params: { invoiceId: inv } }), 200, "control: Marc reads the invoice");
  expectStatus(await callOp(rig, "getCustomer", { who: marc, params: { customerId: verhaegen.customerId } }), 200, "control: Marc reads the customer");

  const missInv = missingId("inv");
  await expectSameAsMissing(rig, "Sofia reads an Aurore invoice", () => callOp(rig, "getInvoice", { who: sofia, params: { invoiceId: inv } }), () => callOp(rig, "getInvoice", { who: sofia, params: { invoiceId: missInv } }), inv, missInv);
  const missCus = missingId("cus");
  await expectSameAsMissing(rig, "Sofia reads an Aurore customer", () => callOp(rig, "getCustomer", { who: sofia, params: { customerId: verhaegen.customerId } }), () => callOp(rig, "getCustomer", { who: sofia, params: { customerId: missCus } }), verhaegen.customerId, missCus);
});
