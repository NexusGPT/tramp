/**
 * High-risk row 5 (PRD test plan): a bill paid without its approvals.
 * (docs/BUILD-PLAN.md "How each risk is proven") "Pay" on the Delvaux bill at step 1 of 2 must be refused, with
 * no payment written and no call to the bank. docs/CONTRACT.md "## Errors": a pay before every approval is
 * not_allowed (403).
 *
 * Fails first on: the stub service (501 not_built).
 * Fails on the built service if: create-payment-order checks the role but not the approval chain; it pays at
 * step 2 of 2; it pays a bill still being checked; it calls the bank before deciding; it writes a payment order
 * row for a refused pay.
 * Positive control: once Camille and Marc have both approved, the same Pay answers 201 with one payment order and
 * one bank call.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { CAMILLE, count, expectRefused, expectStatus, fixtureFile, lit, MARC, money, readValues, RIG_TIMEOUT_MS, startRig, TEST_TIMEOUT_MS } from "./rig.js";
import type { Rig } from "./rig.js";

let rig: Rig;
beforeAll(async () => {
  rig = await startRig({
    name: "paybefore",
    seed: true,
    fixtures: { "new-bill": readValues({ supplier: "Papeterie Ouest", invoiceNumber: "PO-HR5", total: money(8000), dueOn: "2026-12-20", iban: "BE62 5100 0754 7060" }) },
  });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

interface Bill {
  billId: string;
  stage: string;
  warnings: string[];
  approval: { stepsTotal: number; currentStep: number | null };
}

it("HR-05 Pay before every approval is refused, with no payment written and no call to the bank", { timeout: TEST_TIMEOUT_MS }, async () => {
  const camille = await rig.signIn(CAMILLE);
  const marc = await rig.signIn(MARC);
  const list = await rig.call("GET", "/v1/bills?month=2026-12", { token: camille.token });
  expectStatus(list, 200, "Camille lists December bills");
  const row = (list.body as { items: Array<{ billId: string; supplier: { name: string } }> }).items.find((b) => b.supplier.name.startsWith("Delvaux"));
  expect(row, "the demo seed holds the Delvaux bill").toBeDefined();
  const billId = row!.billId;
  const getBill = async (who = camille) => {
    const a = await rig.call("GET", `/v1/bills/${billId}`, { token: who.token });
    expectStatus(a, 200, "read the Delvaux bill");
    return a.body as Bill;
  };
  const orders = () => count(rig, `SELECT count(*) FROM payment_order WHERE bill_id = ${lit(billId)}`);
  const pay = (who: typeof camille) => rig.call("POST", `/v1/bills/${billId}/payment-order`, { token: who.token, body: {} });

  let bill = await getBill();
  expect(bill.stage, "Delvaux waits for approval").toBe("to_approve");
  expect(bill.approval.stepsTotal, "two steps (€1,633.46 is above €500)").toBe(2);
  expect(bill.approval.currentStep, "at step 1").toBe(1);

  // step 1 of 2: refused for the member and for the finance lead
  expectRefused(await pay(camille), ["not_allowed"], "Camille pays at step 1 of 2");
  expectRefused(await pay(marc), ["not_allowed"], "Marc pays at step 1 of 2");
  expect(orders(), "no payment order at step 1").toBe(0);
  expect(rig.bankCalls.length, "no bank call at step 1").toBe(0);

  // step 2 of 2: Camille approved, Marc has not
  expectStatus(await rig.call("POST", `/v1/bills/${billId}/approve`, { token: camille.token, body: { warningsShown: bill.warnings } }), 200, "Camille approves step 1");
  bill = await getBill();
  expect(bill.approval.currentStep, "now at step 2").toBe(2);
  expect(bill.stage, "still to approve").toBe("to_approve");
  expectRefused(await pay(camille), ["not_allowed"], "Camille pays at step 2 of 2");
  expectRefused(await pay(marc), ["not_allowed"], "Marc pays at step 2 of 2 before giving it");
  expect(orders(), "no payment order at step 2").toBe(0);
  expect(rig.bankCalls.length, "no bank call at step 2").toBe(0);

  // a bill still being checked (to_check) is never paid either
  const added = await rig.call("POST", "/v1/bills", { token: camille.token, body: { entityId: camille.me.entitiesInScope[0]!.id, source: "photo", file: fixtureFile("new-bill") } });
  expectStatus(added, 201, "Camille adds a bill");
  const fresh = added.body as Bill;
  expect(fresh.stage, "a new bill starts in to_check").toBe("to_check");
  expectRefused(await rig.call("POST", `/v1/bills/${fresh.billId}/payment-order`, { token: marc.token, body: {} }), ["not_allowed"], "Pay on a bill in to_check");
  expect(count(rig, `SELECT count(*) FROM payment_order WHERE bill_id = ${lit(fresh.billId)}`), "no payment order for the bill in to_check").toBe(0);
  expect(rig.bankCalls.length, "still no bank call").toBe(0);

  // positive control: every approval given, the same Pay works once
  bill = await getBill(marc);
  expectStatus(await rig.call("POST", `/v1/bills/${billId}/approve`, { token: marc.token, body: { warningsShown: bill.warnings } }), 200, "control: Marc approves step 2");
  expect((await getBill()).stage, "control: to_pay").toBe("to_pay");
  expectStatus(await pay(camille), 201, "control: Pay after both approvals");
  expect(orders(), "control: one payment order").toBe(1);
  expect(rig.bankCalls.length, "control: one bank call").toBe(1);
});
