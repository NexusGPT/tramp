/**
 * Protects docs/spec/reimbursements.md section 9, row 2 "A guest or employee sees another entity":
 * "A Lumen employee asks for Aurore's batch `pbt_aur1120` and gets `not_found`".
 *
 * The batch is built by the pay-back job from one approved pay-back of Aurore. The Lumen employee asks for it twice:
 * the batch list filtered on Aurore, and Pay on the batch itself.
 * Fails first on: the stub (listPayBackBatches answers 501).
 * Fails on the built service if: either call answers anything but not_found, or Pay creates a payment order.
 * Positive control: Marc lists Aurore's batches and finds it.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { money, readValues } from "../../rig.js";
import { approvedPayBack, batchesAfterJob, call, countOf, expectCode, financeLeadApproves, gate, group, IBAN_A, ok, person, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import type { Rig } from "./kit.js";

const GATE = gate(["approveItem", "createPayBack", "getPayBack", "listPayBackBatches", "payPayBackBatch", "setPayBackSettings", "setPayeeAccount", "submitPayBack", "v2-pay-backs"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("payh02", { fixtures: { "tms-pb-4680": readValues({ supplier: "Brasserie du Parc", total: money(4680), date: "2026-11-12" }) } });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-014 PAY 2: a Lumen employee gets not_found for Aurore's pay-back batch", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const ines = await person(rig, g.marc, "Inès Dubois", "member", [g.aurore]);
  const lumenEmployee = await person(rig, g.marc, "Noah Lumen", "member", [g.lumen]);
  await requireServed(rig, g.marc, ["listPayBackBatches", "payPayBackBatch", "getPayBack"]);
  await financeLeadApproves(rig, g);
  await ok(rig, ines, "setPayeeAccount", { body: { holderName: "Inès Dubois", iban: IBAN_A, currency: "EUR" } }, "Inès gives her account");
  await approvedPayBack(rig, ines, g.marc, 4680, "Brasserie du Parc", "tms-pb-4680");

  const batches = await batchesAfterJob(rig, g, "2026-11-20");
  expect(batches.length, "control: Marc sees Aurore's batch").toBeGreaterThan(0);
  const batch = batches[0]!.id;
  const orders = countOf(rig, "SELECT count(*) FROM payment_order");

  expectCode(await call(rig, lumenEmployee, "listPayBackBatches", { query: { entityId: g.aurore } }), "not_found", "the Lumen employee lists Aurore's batches");
  expectCode(await call(rig, lumenEmployee, "payPayBackBatch", { params: { batchId: batch } }), "not_found", "the Lumen employee pays Aurore's batch");
  expect(countOf(rig, "SELECT count(*) FROM payment_order"), "no payment order is made").toBe(orders);
});
