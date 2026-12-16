/**
 * Protects docs/spec/reimbursements.md section 9, row 3 "An employee approves their own pay-back":
 * "Camille submits €46.80 and calls `approveItem` of approvals.md on it: `not_allowed`, no approval row".
 *
 * Camille is made a finance lead approver of Aurore's pay-backs' step here, so she is eligible for the task.
 * Fails first on: the stub (getPayBack answers 501).
 * Fails on the built service if: Camille's approveItem answers anything but not_allowed, or the task leaves `waiting`.
 * Positive control: Marc approves the same task (200) and the pay-back becomes `approved`.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { money, readValues } from "../../rig.js";
import { call, countOf, expectCode, fileOf, financeLeadApproves, gate, group, lit, ok, person, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS, waitingTask } from "./kit.js";
import type { Rig } from "./kit.js";

const GATE = gate(["approveItem", "createPayBack", "getPayBack", "setPayBackSettings", "submitPayBack"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("payh03", { fixtures: { "tms-pb-4680": readValues({ supplier: "Brasserie du Parc", total: money(4680), date: "2026-11-12" }) } });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-015 PAY 3: Camille cannot approve her own €46.80 pay-back", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const camilleLead = await person(rig, g.marc, "Camille Approver", "finance_lead");
  await requireServed(rig, g.marc, ["getPayBack", "approveItem"]);
  await financeLeadApproves(rig, g);

  const pb = await ok<{ id: string }>(rig, camilleLead, "createPayBack", { body: { kind: "purchase", values: { merchant: "Brasserie du Parc", amount: { cents: 4680, currency: "EUR" }, purchaseDate: "2026-11-12", note: null }, receipts: [fileOf("tms-pb-4680")] } }, "Camille creates her pay-back");
  await ok(rig, camilleLead, "submitPayBack", { params: { payBackId: pb.id } }, "Camille submits it");
  const { flowId, taskId } = waitingTask(rig, pb.id);
  const approvedBefore = countOf(rig, `SELECT count(*) FROM approval_task WHERE flow_id = ${lit(flowId)} AND state = 'approved'`);

  const own = await call(rig, camilleLead, "approveItem", { params: { flowId }, body: { taskId, warningsShown: [], checklistTicked: [], asException: false, reason: null } });
  expectCode(own, "not_allowed", "Camille approves her own pay-back");
  expect(countOf(rig, `SELECT count(*) FROM approval_task WHERE flow_id = ${lit(flowId)} AND state = 'approved'`), "no approval is recorded").toBe(approvedBefore);
  expect(rig.sql(`SELECT state FROM approval_task WHERE id = ${lit(taskId)}`)[0]?.[0], "the task still waits").toBe("waiting");

  await ok(rig, g.marc, "approveItem", { params: { flowId }, body: { taskId, warningsShown: [], checklistTicked: [], asException: false, reason: null } }, "control: Marc approves it");
  expect((await ok<{ state: string }>(rig, g.marc, "getPayBack", { params: { payBackId: pb.id } })).state, "control: the pay-back is approved").toBe("approved");
});
