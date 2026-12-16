/**
 * Protects docs/spec/reimbursements.md section 9, row 7 "Money goes to a changed IBAN with no warning":
 * "Inès changes her IBAN after approval; the Pay screen shows "new bank account" and the batch needs a new tap".
 *
 * Inès's pay-back is approved and batched with her first account; then she sets a new account. The batch answer is
 * what the Pay screen shows.
 * Fails first on: the stub (listPayBackBatches answers 501).
 * Fails on the built service if: the batch answer carries no "new bank account" warning for her; a payment order sends
 * money to the old account; or the batch is paid before a tap made after the change.
 * Positive control: the tap after the change succeeds and its order carries the NEW account only.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { money, readValues } from "../../rig.js";
import { approvedPayBack, batchesAfterJob, countOf, financeLeadApproves, gate, group, IBAN_A, IBAN_B, lit, ok, person, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import type { Rig } from "./kit.js";

const GATE = gate(["approveItem", "createPayBack", "getPayBack", "listPayBackBatches", "payPayBackBatch", "setPayBackSettings", "setPayeeAccount", "submitPayBack", "v2-pay-backs"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("payh07", { fixtures: { "tms-pb-4680": readValues({ supplier: "Brasserie du Parc", total: money(4680), date: "2026-11-12" }) } });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-019 PAY 7: a new IBAN after approval is shown as 'new bank account' and only a new tap pays it", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const ines = await person(rig, g.marc, "Inès Dubois", "member", [g.aurore]);
  await requireServed(rig, g.marc, ["listPayBackBatches", "payPayBackBatch", "getPayBack"]);
  await financeLeadApproves(rig, g);
  await ok(rig, ines, "setPayeeAccount", { body: { holderName: "Inès Dubois", iban: IBAN_A, currency: "EUR" } }, "Inès gives her first account");
  await approvedPayBack(rig, ines, g.marc, 4680, "Brasserie du Parc", "tms-pb-4680");
  const batch = (await batchesAfterJob(rig, g, "2026-11-20"))[0]?.id;
  expect(batch, "the job built the batch").toBeDefined();
  const before = await ok<{ items: Array<{ id: string }> }>(rig, g.marc, "listPayBackBatches", { query: { entityId: g.aurore } }, "the Pay screen before the change");
  expect(/new.bank.account/.test(JSON.stringify(before.items.find((b) => b.id === batch) ?? {}).toLowerCase()), "control: no warning before the change").toBe(false);

  await ok(rig, ines, "setPayeeAccount", { body: { holderName: "Inès Dubois", iban: IBAN_B, currency: "EUR" } }, "Inès changes her account after the approval");
  const shown = await ok<{ items: Array<{ id: string }> }>(rig, g.marc, "listPayBackBatches", { query: { entityId: g.aurore } }, "the Pay screen reads the batch");
  const text = JSON.stringify(shown.items.find((b) => b.id === batch) ?? {}).toLowerCase();
  expect(/new.bank.account/.test(text), "the batch shows 'new bank account' for Inès").toBe(true);
  expect(countOf(rig, `SELECT count(*) FROM payment_order WHERE batch_id = ${lit(batch!)}`), "nothing is paid before a tap made after the change").toBe(0);

  await ok(rig, g.marc, "payPayBackBatch", { params: { batchId: batch! } }, "control: Marc taps Pay after seeing the warning");
  const orders = rig.sql(`SELECT row_to_json(po)::text FROM payment_order po WHERE batch_id = ${lit(batch!)}`).map((r) => r[0]!);
  expect(orders.length, "control: one order").toBe(1);
  expect(orders[0]!.includes(IBAN_B), "the order goes to the new account").toBe(true);
  expect(orders[0]!.includes(IBAN_A), "the order never goes to the old account").toBe(false);
});
