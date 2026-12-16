/**
 * Protects docs/spec/reimbursements.md section 9, row 12 "A receipt paid back twice":
 * "The same receipt file sent on two pay-backs shows "already paid back" on the second, and the bulk approve skips it".
 *
 * The bulk approve is the bulk request of the pay-backs list (`bulkPayBacks`) acting on both ids.
 * Fails first on: the stub (getPayBack answers 501).
 * Fails on the built service if: the second pay-back carries no "already paid back" mark, or the bulk action approves it.
 * Positive control: the first pay-back carries no such mark and is approved by the same bulk action.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { money, readValues } from "../../rig.js";
import { call, fileOf, financeLeadApproves, gate, group, ok, person, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import type { Rig } from "./kit.js";

const GATE = gate(["bulkPayBacks", "createPayBack", "getPayBack", "setPayBackSettings", "submitPayBack"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("payh12", { fixtures: { "tms-pb-4680": readValues({ supplier: "Brasserie du Parc", total: money(4680), date: "2026-11-12" }) } });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

const marked = (body: unknown) => /already.paid.back/.test(JSON.stringify(body).toLowerCase());

GATE.it("TESTS-MONEY-SPEND-024 PAY 12: the same receipt on a second pay-back is marked 'already paid back' and skipped by the bulk approve", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const ines = await person(rig, g.marc, "Inès Dubois", "member", [g.aurore]);
  await requireServed(rig, g.marc, ["getPayBack"]);
  await financeLeadApproves(rig, g);
  const make = async (label: string) => {
    const pb = await ok<{ id: string }>(rig, ines, "createPayBack", { body: { kind: "purchase", values: { merchant: "Brasserie du Parc", amount: { cents: 4680, currency: "EUR" }, purchaseDate: "2026-11-12", note: null }, receipts: [fileOf("tms-pb-4680")] } }, label);
    await ok(rig, ines, "submitPayBack", { params: { payBackId: pb.id } }, `${label}: submit`);
    return pb.id;
  };
  const first = await make("the first pay-back");
  const second = await make("the second pay-back with the same receipt");

  const a = await ok(rig, g.marc, "getPayBack", { params: { payBackId: first } });
  const b = await ok(rig, g.marc, "getPayBack", { params: { payBackId: second } });
  expect(marked(a), "control: the first pay-back is not marked").toBe(false);
  expect(marked(b), "the second pay-back shows 'already paid back'").toBe(true);

  await call(rig, g.marc, "bulkPayBacks", { body: { ids: [first, second], action: "approve" } });
  expect((await ok<{ state: string }>(rig, g.marc, "getPayBack", { params: { payBackId: first } })).state, "control: the bulk action approves the first").toBe("approved");
  expect((await ok<{ state: string }>(rig, g.marc, "getPayBack", { params: { payBackId: second } })).state, "the bulk action skips the second").toBe("pending");
});
