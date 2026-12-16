/**
 * Protects docs/spec/reimbursements.md section 9, row 11 "A cancelled payment is still sent":
 * "Marc cancels the order for Inès; a second Pay on the batch makes no order for her".
 *
 * The batch holds Inès's and Tomas's approved pay-backs. Marc pays it, cancels Inès's payment (then `reject`), and
 * taps Pay again.
 * Fails first on: the stub (listPayBackBatches answers 501).
 * Fails on the built service if: the second Pay makes a new order for Inès, or her cancelled order is handed again.
 * Positive control: the first Pay made one order for Inès and one for Tomas.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { money, readValues } from "../../rig.js";
import { approvedPayBack, batchesAfterJob, call, countOf, expectCode, financeLeadApproves, gate, group, IBAN_A, IBAN_B, lit, ok, person, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import type { Rig } from "./kit.js";

const GATE = gate(["approveItem", "cancelPayBackPayment", "createPayBack", "getPayBack", "listPayBackBatches", "payPayBackBatch", "setPayBackSettings", "setPayeeAccount", "submitPayBack", "v2-pay-backs"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("payh11", {
    fixtures: { "tms-pb-4680": readValues({ supplier: "Brasserie du Parc", total: money(4680), date: "2026-11-12" }), "tms-pb-2000": readValues({ supplier: "Verdalia", total: money(2000), date: "2026-11-12" }) },
  });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-023 PAY 11: after Marc cancels Inès's payment, a second Pay on the batch makes no order for her", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const ines = await person(rig, g.marc, "Inès Dubois", "member", [g.aurore]);
  const tomas = await person(rig, g.marc, "Tomas Janssens", "member", [g.aurore]);
  await requireServed(rig, g.marc, ["getPayBack", "listPayBackBatches", "payPayBackBatch", "cancelPayBackPayment"]);
  await financeLeadApproves(rig, g);
  await ok(rig, ines, "setPayeeAccount", { body: { holderName: "Inès Dubois", iban: IBAN_A, currency: "EUR" } }, "Inès gives her account");
  await ok(rig, tomas, "setPayeeAccount", { body: { holderName: "Tomas Janssens", iban: IBAN_B, currency: "EUR" } }, "Tomas gives his account");
  const inesPb = await approvedPayBack(rig, ines, g.marc, 4680, "Brasserie du Parc", "tms-pb-4680");
  await approvedPayBack(rig, tomas, g.marc, 2000, "Verdalia", "tms-pb-2000");
  const batch = (await batchesAfterJob(rig, g, "2026-11-20"))[0]?.id;
  expect(batch, "the job built the batch").toBeDefined();
  const ordersOf = (p: string) => countOf(rig, `SELECT count(*) FROM payment_order WHERE batch_id = ${lit(batch!)} AND payee_person_id = ${lit(p)}`);

  await ok(rig, g.marc, "payPayBackBatch", { params: { batchId: batch! } }, "Marc pays the batch");
  expect([ordersOf(ines.personId), ordersOf(tomas.personId)], "control: one order each").toEqual([1, 1]);

  await ok(rig, g.marc, "cancelPayBackPayment", { params: { payBackId: inesPb }, body: { then: "reject" } }, "Marc cancels Inès's payment");
  expectCode(await call(rig, g.marc, "payPayBackBatch", { params: { batchId: batch! } }), "conflict", "the second Pay on the batch (already handed to the bank app)");
  expect(ordersOf(ines.personId), "no new order for Inès").toBe(1);
  expect(countOf(rig, `SELECT count(*) FROM payment_order WHERE batch_id = ${lit(batch!)} AND payee_person_id = ${lit(ines.personId)} AND state = 'handed_to_bank_app'`), "her cancelled order is not handed to the bank app").toBe(0);
});
