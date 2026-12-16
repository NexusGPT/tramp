/**
 * Protects docs/spec/reimbursements.md section 9, row 15 "A client's name leaks in the transfer text":
 * "The transfer text holds the employee's initial and last name and the batch id only, never the merchant or the
 * entity's client". The pattern is section 7 `TRANSFER_TEXT` "Pay-back {first initial} {last name} {batch}".
 *
 * The pay-back's merchant and note carry an invented client's name ("Acme Chemicals").
 * Fails first on: the stub (listPayBackBatches answers 501).
 * Fails on the built service if: the order's text is not exactly "Pay-back I Dubois <batch id>", or it holds the
 * merchant or the client's name.
 * Positive control: one order is made for Inès and carries a text.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { money, readValues } from "../../rig.js";
import { approvedPayBack, batchesAfterJob, financeLeadApproves, gate, group, IBAN_A, lit, ok, person, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import type { Rig } from "./kit.js";

const GATE = gate(["approveItem", "createPayBack", "listPayBackBatches", "payPayBackBatch", "setPayBackSettings", "setPayeeAccount", "submitPayBack", "v2-pay-backs"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("payh15", { fixtures: { "tms-pb-acme": readValues({ supplier: "Acme Chemicals canteen", total: money(4680), date: "2026-11-12" }) } });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-027 PAY 15: the transfer text is 'Pay-back I Dubois <batch>' and never names the merchant or a client", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const ines = await person(rig, g.marc, "Inès Dubois", "member", [g.aurore]);
  await requireServed(rig, g.marc, ["listPayBackBatches", "payPayBackBatch"]);
  await financeLeadApproves(rig, g);
  await ok(rig, ines, "setPayeeAccount", { body: { holderName: "Inès Dubois", iban: IBAN_A, currency: "EUR" } }, "Inès gives her account");
  await approvedPayBack(rig, ines, g.marc, 4680, "Acme Chemicals canteen", "tms-pb-acme");
  const batch = (await batchesAfterJob(rig, g, "2026-11-20"))[0]?.id;
  expect(batch, "the job built the batch").toBeDefined();

  await ok(rig, g.marc, "payPayBackBatch", { params: { batchId: batch! } }, "Marc pays the batch");
  const texts = rig.sql(`SELECT free_text FROM payment_order WHERE batch_id = ${lit(batch!)} AND payee_person_id = ${lit(ines.personId)}`).map((r) => r[0] ?? "");
  expect(texts.length, "control: one order for Inès").toBe(1);
  expect(texts[0], "the transfer text").toBe(`Pay-back I Dubois ${batch}`);
  expect(/acme|canteen/i.test(texts[0]!), "the text names the merchant or the client").toBe(false);
});
