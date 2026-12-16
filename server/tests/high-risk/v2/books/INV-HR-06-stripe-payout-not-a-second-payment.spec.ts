// Protects docs/spec/receivables.md section 9, row 6: "A Stripe payout counted as a second payment".
/**
 * Row (area file): A €1,210.00 card payment then its €1,210.00 Stripe payout on the bank leave AUR-2026-0042 paid once
 * and show no paid-twice row. The card payment is the contract's customer_payment (source stripe) applied to the
 * invoice; the payout is a bank movement from Stripe.
 * Fails first on: the stub service (sendInvoice, listMoneyIn answer 501 not_built).
 * Fails on the built service if: the payout is read as new money in and applied or flagged paid twice.
 * Positive control: the payout is read by the money-in job (listed in Money in), so "no second application" is measured.
 */
import { expect } from "vitest";
import { AURORE, AURORE_IBAN, ORG, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, arrangeCustomer, arrangeDraft, arrangeInvoicing, booksRig, callOp, eur, expectBuilt, expectStatus, invoiceRow, laneId, lit, moneyOf, people, reviewAndSend, runAreaJobs, seedMovement, seedV2, textOf, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["sendInvoice", "listMoneyIn", "applyPayment"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("inv06");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-066 INV-HR-06 a card payment and its Stripe payout pay the invoice once, with no paid-twice row", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["sendInvoice", "listMoneyIn", "applyPayment"]);
  const { marc } = await people(rig);
  await arrangeInvoicing(rig, marc);
  const dufour = await arrangeCustomer(rig, marc, "Cabinet Dufour SRL");
  const inv = await arrangeDraft(rig, marc, dufour);
  expectStatus(await reviewAndSend(rig, marc, inv, "finalise_only"), 200, "finalise");
  const card = laneId("cpy", 1);
  seedV2(rig, "customer_payment", { id: card, organisationId: ORG, customerId: dufour.customerId, movementId: null, source: "stripe", amount: eur(121000), receivedOn: "2026-11-18", unapplied: eur(121000), payerName: "Cabinet Dufour SRL", payerIban: null, reference: null, structuredReference: null, state: "unapplied", skipReason: null, stripePaymentId: "pi_testsmoneybo0001" });
  expectStatus(await callOp(rig, "applyPayment", { who: marc, params: { paymentId: card }, body: { invoiceId: inv, amount: eur(121000) } }), 200, "the card payment pays the invoice");

  const payout = seedMovement(rig, { n: 1, entityId: AURORE, iban: AURORE_IBAN, date: "2026-11-20", cents: 121000, counterparty: "STRIPE PAYMENTS UK LTD", direction: "in", reference: "STRIPE PAYOUT po_testsmoneybo0001" });
  await runAreaJobs(rig, "invoices", { today: "2026-11-20", now: "2026-11-20T08:00:00+01:00" });
  const moneyIn = await callOp(rig, "listMoneyIn", { who: marc, query: { entityId: AURORE } });
  expectStatus(moneyIn, 200, "Marc opens Money in");
  expect(textOf(moneyIn.body), "control: the payout was read").toContain(payout);

  const appliedSum = rig.sql(`SELECT id FROM payment_application WHERE invoice_id = ${lit(inv)} AND state = 'applied'`).reduce((s, [id]) => s + (moneyOf(rig, "payment_application", id!, "amount")?.cents ?? 0), 0);
  expect(appliedSum, "the invoice is paid once: €1,210.00 applied in all").toBe(121000);
  expect(invoiceRow(rig, inv).state, "paid").toBe("paid");
  expect(textOf(moneyIn.body).toLowerCase(), "no paid-twice row").not.toMatch(/paid[_ ]twice/);
});
