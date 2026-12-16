/**
 * Protects docs/spec/reimbursements.md section 9, row 8 "An amount is raised after approval and paid":
 * "Inès raises €46.80 to €146.80 after Camille approved: the pay-back is back to pending, absent from the batch".
 *
 * Fails first on: the stub (getPayBack answers 501).
 * Fails on the built service if: the raised pay-back stays approved, or the batch job puts it in a batch.
 * Positive control: Tomas's approved €20.00 pay-back, left alone, is batched by the same job run.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { money, readValues } from "../../rig.js";
import { approvedPayBack, batchesAfterJob, financeLeadApproves, gate, group, IBAN_A, IBAN_B, ok, person, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import type { Rig } from "./kit.js";

const GATE = gate(["approveItem", "correctPayBack", "createPayBack", "getPayBack", "listPayBackBatches", "setPayBackSettings", "setPayeeAccount", "submitPayBack", "v2-pay-backs"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("payh08", {
    fixtures: { "tms-pb-4680": readValues({ supplier: "Brasserie du Parc", total: money(4680), date: "2026-11-12" }), "tms-pb-2000": readValues({ supplier: "Verdalia", total: money(2000), date: "2026-11-12" }) },
  });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-020 PAY 8: a pay-back raised from €46.80 to €146.80 after approval goes back to pending and out of the batch", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const ines = await person(rig, g.marc, "Inès Dubois", "member", [g.aurore]);
  const tomas = await person(rig, g.marc, "Tomas Janssens", "member", [g.aurore]);
  await requireServed(rig, g.marc, ["getPayBack", "correctPayBack", "listPayBackBatches"]);
  await financeLeadApproves(rig, g);
  await ok(rig, ines, "setPayeeAccount", { body: { holderName: "Inès Dubois", iban: IBAN_A, currency: "EUR" } }, "Inès gives her account");
  await ok(rig, tomas, "setPayeeAccount", { body: { holderName: "Tomas Janssens", iban: IBAN_B, currency: "EUR" } }, "Tomas gives his account");
  const raised = await approvedPayBack(rig, ines, g.marc, 4680, "Brasserie du Parc", "tms-pb-4680");
  const kept = await approvedPayBack(rig, tomas, g.marc, 2000, "Verdalia", "tms-pb-2000");

  await ok(rig, ines, "correctPayBack", { params: { payBackId: raised }, body: { values: { amount: { cents: 14680, currency: "EUR" } } } }, "Inès raises the amount");
  const after = await ok<{ state: string; amount: { cents: number } }>(rig, g.marc, "getPayBack", { params: { payBackId: raised } });
  expect(after.amount.cents, "the raise is stored").toBe(14680);
  expect(after.state, "the raised pay-back is back to pending").toBe("pending");

  const text = JSON.stringify(await batchesAfterJob(rig, g, "2026-11-20"));
  expect(text.includes(raised), "the raised pay-back is in no batch").toBe(false);
  expect(text.includes(kept), "control: Tomas's approved pay-back is batched").toBe(true);
});
