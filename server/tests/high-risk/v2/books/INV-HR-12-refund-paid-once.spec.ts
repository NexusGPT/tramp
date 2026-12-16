// Protects docs/spec/receivables.md section 9, row 12: "A refund paid twice".
/**
 * Row (area file): While the first order is live, a second `POST /v1/refunds/{id}/payment-order` answers `conflict` and
 * `payment_order` holds 1 live row for that refund (bill-pay.md's key). Spine 6: one subject, one payment order.
 * Fails first on: the stub service (createRefund, payRefund answer 501 not_built).
 * Fails on the built service if: the second call writes a second order, or two calls at once both write.
 * Positive control: the first call answers 200 and writes the one order; the bank fake counts one payment.
 */
import { expect } from "vitest";
import { ORG, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, arrangeCustomer, booksRig, callOp, countOf, errorCode, eur, expectBuilt, expectStatus, laneId, people, seedV2, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["createRefund", "payRefund"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("inv12", { bankDelayMs: 300 });
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-072 INV-HR-12 a refund makes one payment order: the second request answers conflict", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["createRefund", "payRefund"]);
  const { marc } = await people(rig);
  const dufour = await arrangeCustomer(rig, marc, "Cabinet Dufour SRL");
  const paid = laneId("cpy", 1);
  seedV2(rig, "customer_payment", { id: paid, organisationId: ORG, customerId: dufour.customerId, movementId: null, source: "by_hand", amount: eur(121000), receivedOn: "2026-11-18", unapplied: eur(121000), payerName: "Cabinet Dufour SRL", payerIban: "BE00 0000 0000 4455", reference: null, structuredReference: null, state: "unapplied", skipReason: null, stripePaymentId: null });
  const refund = await callOp(rig, "createRefund", { who: marc, body: { fromType: "payment", fromId: paid, amount: eur(121000), date: "2026-11-19", method: "transfer", payeeIban: "BE00 0000 0000 4455" } });
  expectStatus(refund, 201, "Marc creates the refund");
  const refundId = (refund.body as { id: string }).id;
  const orders = () => countOf(rig, `SELECT count(*) FROM payment_order WHERE row_to_json(payment_order)::text LIKE '%${refundId}%'`);
  const bankBefore = rig.bankCalls.length;

  const [one, two] = await Promise.all([
    callOp(rig, "payRefund", { who: marc, params: { refundId } }),
    callOp(rig, "payRefund", { who: marc, params: { refundId } }),
  ]);
  const statuses = [one.status, two.status].sort();
  expect(statuses, `one order goes through, the other is refused (${one.text.slice(0, 120)} | ${two.text.slice(0, 120)})`).toEqual([200, 409]);
  expect([errorCode(one), errorCode(two)], "the refusal is conflict").toContain("conflict");
  const third = await callOp(rig, "payRefund", { who: marc, params: { refundId } });
  expect(errorCode(third), "a later request while the order is live: conflict").toBe("conflict");
  expect(orders(), "payment_order holds 1 row for the refund").toBe(1);
  expect(rig.bankCalls.length - bankBefore, "control: the bank fake counts one payment").toBe(1);
});
