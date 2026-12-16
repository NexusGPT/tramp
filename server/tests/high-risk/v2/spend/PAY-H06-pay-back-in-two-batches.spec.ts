/**
 * Protects docs/spec/reimbursements.md section 9, row 6 "A pay-back sits in two batches":
 * "A pay-back `in_batch` added to a new batch by the job on the next day: it stays in one batch".
 *
 * The job runs on 20 Nov (builds the batch) and again on 21 Nov. Membership is read from what the service answers:
 * the batches whose answer names the pay-back, and the payment orders that carry it.
 * Fails first on: the stub (listPayBackBatches answers 501).
 * Fails on the built service if: after the second run, two batches name the pay-back, or it has two payment orders.
 * Positive control: after the first run, exactly one batch names it and its state is `in_batch`.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { money, readValues } from "../../rig.js";
import { approvedPayBack, batchesAfterJob, countOf, financeLeadApproves, gate, group, IBAN_A, lit, ok, person, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import type { Rig } from "./kit.js";

const GATE = gate(["approveItem", "createPayBack", "getPayBack", "listPayBackBatches", "setPayBackSettings", "setPayeeAccount", "submitPayBack", "v2-pay-backs"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("payh06", { fixtures: { "tms-pb-4680": readValues({ supplier: "Brasserie du Parc", total: money(4680), date: "2026-11-12" }) } });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-018 PAY 6: the next day's batch job leaves a batched pay-back in its one batch", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const ines = await person(rig, g.marc, "Inès Dubois", "member", [g.aurore]);
  await requireServed(rig, g.marc, ["listPayBackBatches", "getPayBack"]);
  await financeLeadApproves(rig, g);
  await ok(rig, ines, "setPayeeAccount", { body: { holderName: "Inès Dubois", iban: IBAN_A, currency: "EUR" } }, "Inès gives her account");
  const pb = await approvedPayBack(rig, ines, g.marc, 4680, "Brasserie du Parc", "tms-pb-4680");

  const day1 = await batchesAfterJob(rig, g, "2026-11-20");
  expect(day1.filter((b) => JSON.stringify(b).includes(pb)).length, "control: one batch names the pay-back after day 1").toBe(1);
  expect((await ok<{ state: string }>(rig, g.marc, "getPayBack", { params: { payBackId: pb } })).state, "control: the pay-back is in a batch").toBe("in_batch");

  const day2 = await batchesAfterJob(rig, g, "2026-11-21");
  expect(day2.filter((b) => JSON.stringify(b).includes(pb)).length, "batches naming the pay-back after day 2").toBe(1);
  expect(countOf(rig, `SELECT count(DISTINCT po.batch_id) FROM payment_order po JOIN pay_back pb ON pb.payment_order_id = po.id WHERE pb.id = ${lit(pb)}`), "batches holding its payment order").toBeLessThanOrEqual(1);
});
