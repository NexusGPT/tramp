// Protects docs/spec/receivables.md section 9, row 11: "A forged Stripe event marks an invoice paid".
/**
 * Row (area file): `POST /hooks/stripe/{id}` with a wrong signature answers 400 and AUR-2026-0042 stays open.
 * Fails first on: the stub service (sendInvoice, receiveStripeEvent answer 501 not_built).
 * Fails on the built service if: the event is parsed and applied before its signature is checked, or with no secret.
 * Positive control: the invoice is open with its full amount before the event (the probe reads the right row);
 * no customer_payment is written by the forged event.
 */
import { expect } from "vitest";
import { AURORE, ORG, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, arrangeCustomer, arrangeDraft, arrangeInvoicing, booksRig, callOp, countOf, expectBuilt, expectStatus, invoiceRow, people, reviewAndSend, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["sendInvoice", "receiveStripeEvent"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("inv11");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-071 INV-HR-11 a Stripe event with a wrong signature answers 400 and the invoice stays open", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["sendInvoice", "receiveStripeEvent"]);
  const { marc } = await people(rig);
  await arrangeInvoicing(rig, marc);
  const inv = await arrangeDraft(rig, marc, await arrangeCustomer(rig, marc, "Cabinet Dufour SRL"));
  expectStatus(await reviewAndSend(rig, marc, inv, "finalise_only"), 200, "finalise");
  const connect = await rig.call("POST", "/v1/connections", { token: marc.token, body: { entityId: AURORE, kind: "payments", provider: "stripe", key: "sk_test_51HtmbBooksMoneyTests0002", webhookSecret: "whsec_testsmoneybo0002" } });
  expect(connect.status, `Stripe connects: ${connect.text.slice(0, 200)}`).toBeLessThan(300);
  const connectionId = (connect.body as { id?: string; connection?: { id: string } }).id ?? (connect.body as { connection?: { id: string } }).connection?.id;
  expect(invoiceRow(rig, inv), "control: open for €1,210.00 before the event").toMatchObject({ state: "open", open: 121000 });
  const payments = () => countOf(rig, `SELECT count(*) FROM customer_payment WHERE organisation_id = '${ORG}'`);
  const before = payments();

  const event = { id: "evt_forged", type: "payment_intent.succeeded", data: { object: { id: "pi_forged", amount: 121000, currency: "eur", metadata: { invoiceId: inv } } } };
  const a = await callOp(rig, "receiveStripeEvent", { params: { connectionId: connectionId ?? "con_testsmoneybo9999" }, body: event, headers: { "stripe-signature": "t=1763373600,v1=0000000000000000000000000000000000000000000000000000000000000000" } });
  expect(a.status, `a forged event must answer 400, answered ${a.status} ${a.text.slice(0, 200)}`).toBe(400);
  expect(invoiceRow(rig, inv), "the invoice stays open for its full amount").toMatchObject({ state: "open", open: 121000 });
  expect(payments(), "no payment is written").toBe(before);
});
