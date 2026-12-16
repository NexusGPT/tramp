/**
 * High-risk row 7 (PRD test plan): a payment created twice for one bill.
 * (docs/BUILD-PLAN.md "How each risk is proven") Two "Pay" presses at the same moment: exactly 1 payment and 1 bank
 * call must exist. docs/CONTRACT.md: payment_order is unique (bill_id); a second Pay answers conflict (409).
 *
 * The bank call is slowed (400 ms) so both presses are inside the use case at once: a check-then-insert without
 * a lock or the unique key lets both through.
 * Fails first on: the stub service (501 not_built).
 * Fails on the built service if: two orders are written, or the bank is called twice (e.g. the bank is called
 * before the order row is claimed), or the losing press answers anything but conflict.
 * Positive control: exactly one press answers 201 with a payment order, and its id is the bank call's
 * idempotency key.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { CAMILLE, count, expectStatus, lit, MARC, RIG_TIMEOUT_MS, startRig, TEST_TIMEOUT_MS } from "./rig.js";
import type { Answer, Rig, SignedIn } from "./rig.js";

let rig: Rig;
beforeAll(async () => {
  rig = await startRig({ name: "paytwice", seed: true, bankDelayMs: 400 });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

function oneCreatedRestConflict(answers: Answer[], label: string): string {
  const created = answers.filter((a) => a.status === 201);
  const others = answers.filter((a) => a.status !== 201);
  expect(created.length, `${label}: exactly one press creates the payment (answers ${answers.map((a) => a.status).join(", ")})`).toBe(1);
  for (const o of others) {
    expect.soft(o.status, `${label}: the other press answers conflict, got ${o.status} ${o.text.slice(0, 160)}`).toBe(409);
    expect.soft((o.body as { error?: { code?: string } })?.error?.code, `${label}: code`).toBe("conflict");
  }
  return (created[0]!.body as { paymentOrder: { id: string } }).paymentOrder.id;
}

it("HR-07 two Pay presses at the same moment make exactly one payment order and one bank call", { timeout: TEST_TIMEOUT_MS }, async () => {
  const camille = await rig.signIn(CAMILLE);
  const marc = await rig.signIn(MARC);
  const aurore = camille.me.entitiesInScope[0]!.id;
  const toPay = rig.sql(`SELECT id FROM bill WHERE entity_id = ${lit(aurore)} AND stage = 'to_pay' ORDER BY due_on LIMIT 1`)[0]?.[0];
  expect(toPay, "the demo seed holds an Aurore bill to pay (Elec Benelux)").toBeDefined();
  const orders = (billId: string) => count(rig, `SELECT count(*) FROM payment_order WHERE bill_id = ${lit(billId)}`);
  const pay = (who: SignedIn, billId: string) => rig.call("POST", `/v1/bills/${billId}/payment-order`, { token: who.token, body: {} });
  const seen = await rig.call("GET", `/v1/bills/${toPay}`, { token: camille.token });
  expectStatus(seen, 200, "read the bill to pay");
  expect((seen.body as { stage: string }).stage, "the bill is to pay").toBe("to_pay");
  expect(orders(toPay!), "no payment order yet").toBe(0);

  // case 1: Camille and Marc press Pay at the same moment, and Camille a second time
  const round = await Promise.all([pay(camille, toPay!), pay(marc, toPay!), pay(camille, toPay!)]);
  const orderId = oneCreatedRestConflict(round, "three presses on Elec Benelux");
  expect(orders(toPay!), "exactly one payment order").toBe(1);
  expect(rig.bankCalls.length, "exactly one bank call").toBe(1);
  expect(rig.bankCalls[0]!.idempotencyKey, "the bank call carries the order id as its idempotency key").toBe(orderId);
  const later = await pay(marc, toPay!);
  expect(later.status, `a press after the payment exists answers conflict, got ${later.status}`).toBe(409);
  expect(orders(toPay!), "still one payment order").toBe(1);
  expect(rig.bankCalls.length, "still one bank call").toBe(1);
  const after = await rig.call("GET", `/v1/bills/${toPay}`, { token: camille.token });
  expect((after.body as { paymentOrder: { state: string } | null }).paymentOrder?.state, "the bill shows its one order").toBe("handed_to_bank_app");

  // case 2: the same person double-taps a bill that just reached to_pay (Delvaux, both approvals given now)
  const list = await rig.call("GET", "/v1/bills?month=2026-12", { token: camille.token });
  expectStatus(list, 200, "December bills");
  const delvaux = (list.body as { items: Array<{ billId: string; supplier: { name: string } }> }).items.find((b) => b.supplier.name.startsWith("Delvaux"));
  expect(delvaux, "the seeded Delvaux bill").toBeDefined();
  for (const who of [camille, marc]) {
    const b = await rig.call("GET", `/v1/bills/${delvaux!.billId}`, { token: who.token });
    expectStatus(await rig.call("POST", `/v1/bills/${delvaux!.billId}/approve`, { token: who.token, body: { warningsShown: (b.body as { warnings: string[] }).warnings } }), 200, `${who.me.person.name} approves Delvaux`);
  }
  const callsBefore = rig.bankCalls.length;
  const doubleTap = await Promise.all([pay(camille, delvaux!.billId), pay(camille, delvaux!.billId)]);
  oneCreatedRestConflict(doubleTap, "Camille double-taps Delvaux");
  expect(orders(delvaux!.billId), "Delvaux: exactly one payment order").toBe(1);
  expect(rig.bankCalls.length - callsBefore, "Delvaux: exactly one bank call").toBe(1);
  expect(count(rig, "SELECT count(*) FROM (SELECT bill_id FROM payment_order GROUP BY bill_id HAVING count(*) > 1) d"), "no bill has two payment orders").toBe(0);
});
