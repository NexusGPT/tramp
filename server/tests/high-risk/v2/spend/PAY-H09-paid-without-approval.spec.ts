/**
 * Protects docs/spec/reimbursements.md section 9, row 9 "A pay-back paid with no approval":
 * "A pending €46.80 forced into a batch by the interface: `payPayBackBatch` answers `not_allowed`".
 *
 * The job batches Tomas's approved €20.00 pay-back. Inès's pending €46.80 is then forced into that batch the way a
 * faulty interface would: its state set to `in_batch` and a copy of the batch's payment order made for it.
 * Fails first on: the stub (listPayBackBatches answers 501).
 * Fails on the built service if: Pay answers anything but not_allowed, or any order is handed to the bank app.
 * Positive control: before the forcing, the job batched Tomas's approved pay-back.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { money, readValues } from "../../rig.js";
import { approvedPayBack, batchesAfterJob, call, countOf, expectCode, fileOf, financeLeadApproves, gate, group, IBAN_A, IBAN_B, lit, ok, person, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS, tid } from "./kit.js";
import type { Rig } from "./kit.js";

const GATE = gate(["approveItem", "createPayBack", "getPayBack", "listPayBackBatches", "payPayBackBatch", "setPayBackSettings", "setPayeeAccount", "submitPayBack", "v2-pay-backs"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("payh09", {
    fixtures: { "tms-pb-4680": readValues({ supplier: "Brasserie du Parc", total: money(4680), date: "2026-11-12" }), "tms-pb-2000": readValues({ supplier: "Verdalia", total: money(2000), date: "2026-11-12" }) },
  });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-021 PAY 9: a pending pay-back forced into a batch makes Pay answer not_allowed", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const ines = await person(rig, g.marc, "Inès Dubois", "member", [g.aurore]);
  const tomas = await person(rig, g.marc, "Tomas Janssens", "member", [g.aurore]);
  await requireServed(rig, g.marc, ["getPayBack", "listPayBackBatches", "payPayBackBatch"]);
  await financeLeadApproves(rig, g);
  await ok(rig, ines, "setPayeeAccount", { body: { holderName: "Inès Dubois", iban: IBAN_A, currency: "EUR" } }, "Inès gives her account");
  await ok(rig, tomas, "setPayeeAccount", { body: { holderName: "Tomas Janssens", iban: IBAN_B, currency: "EUR" } }, "Tomas gives his account");
  const pending = await ok<{ id: string }>(rig, ines, "createPayBack", { body: { kind: "purchase", values: { merchant: "Brasserie du Parc", amount: { cents: 4680, currency: "EUR" }, purchaseDate: "2026-11-12", note: null }, receipts: [fileOf("tms-pb-4680")] } }, "Inès's pay-back");
  await ok(rig, ines, "submitPayBack", { params: { payBackId: pending.id } }, "Inès submits it (pending)");
  const approved = await approvedPayBack(rig, tomas, g.marc, 2000, "Verdalia", "tms-pb-2000");

  const batches = await batchesAfterJob(rig, g, "2026-11-20");
  const batch = batches.find((b) => JSON.stringify(b).includes(approved))?.id;
  expect(batch, "control: the job batched Tomas's approved pay-back").toBeDefined();

  const order = rig.sql(`SELECT po.id FROM payment_order po JOIN pay_back pb ON pb.payment_order_id = po.id WHERE pb.id = ${lit(approved)}`)[0]?.[0];
  expect(order, "the batched pay-back has its payment order").toBeDefined();
  const forced = tid("po", 1);
  rig.sql(`INSERT INTO payment_order SELECT (json_populate_record(NULL::payment_order, (row_to_json(po)::jsonb || jsonb_build_object('id', ${lit(forced)}, 'payee_person_id', ${lit(ines.personId)}))::json)).* FROM payment_order po WHERE po.id = ${lit(order!)}`);
  rig.sql(`UPDATE pay_back SET state = 'in_batch', payment_order_id = ${lit(forced)} WHERE id = ${lit(pending.id)}`);

  expectCode(await call(rig, g.marc, "payPayBackBatch", { params: { batchId: batch! } }), "not_allowed", "Marc pays the batch holding a pending pay-back");
  expect(countOf(rig, `SELECT count(*) FROM payment_order WHERE batch_id = ${lit(batch!)} AND state = 'handed_to_bank_app'`), "nothing is handed to the bank app").toBe(0);
});
