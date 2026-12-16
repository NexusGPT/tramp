/**
 * Protects docs/spec/reimbursements.md section 9, row 5 "A pay-back is paid twice":
 * "Marc taps Pay on batch `pbt_aur1117` twice: the second answers `conflict`, one `payment_order` row".
 *
 * Two taps sent at the same moment (Promise.all), which is harder than two taps in a row.
 * Fails first on: the stub (listPayBackBatches answers 501).
 * Fails on the built service if: both taps succeed, the loser is not a conflict, or the batch gets more than one
 * payment order for Inès.
 * Positive control: exactly one tap succeeds and makes the order.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { money, readValues } from "../../rig.js";
import { approvedPayBack, batchesAfterJob, call, countOf, expectCode, financeLeadApproves, gate, group, IBAN_A, lit, ok, person, requireServed, RIG_TIMEOUT_MS, route, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import type { Rig } from "./kit.js";

const GATE = gate(["approveItem", "createPayBack", "getPayBack", "listPayBackBatches", "payPayBackBatch", "setPayBackSettings", "setPayeeAccount", "submitPayBack", "v2-pay-backs"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("payh05", { fixtures: { "tms-pb-4680": readValues({ supplier: "Brasserie du Parc", total: money(4680), date: "2026-11-12" }) } });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-017 PAY 5: two Pay taps on one batch make one payment order and one conflict", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const ines = await person(rig, g.marc, "Inès Dubois", "member", [g.aurore]);
  await requireServed(rig, g.marc, ["listPayBackBatches", "payPayBackBatch", "getPayBack"]);
  await financeLeadApproves(rig, g);
  await ok(rig, ines, "setPayeeAccount", { body: { holderName: "Inès Dubois", iban: IBAN_A, currency: "EUR" } }, "Inès gives her account");
  await approvedPayBack(rig, ines, g.marc, 4680, "Brasserie du Parc", "tms-pb-4680");
  const batch = (await batchesAfterJob(rig, g, "2026-11-20"))[0]?.id;
  expect(batch, "the job built Aurore's batch").toBeDefined();

  const [a, b] = await Promise.all([call(rig, g.marc, "payPayBackBatch", { params: { batchId: batch! } }), call(rig, g.marc, "payPayBackBatch", { params: { batchId: batch! } })]);
  const okStatus = route("payPayBackBatch").status;
  const winners = [a, b].filter((x) => x.status === okStatus);
  expect(winners.length, `control: exactly one tap succeeds (answers ${a.status}, ${b.status})`).toBe(1);
  expectCode([a, b].find((x) => x.status !== okStatus)!, "conflict", "the second tap");
  expect(countOf(rig, `SELECT count(*) FROM payment_order WHERE batch_id = ${lit(batch!)} AND payee_person_id = ${lit(ines.personId)}`), "one payment order for Inès").toBe(1);
});
