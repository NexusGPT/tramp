/**
 * Protects docs/spec/reimbursements.md section 9, row 4 "A finance lead skips an approval step":
 * "Marc calls `approveItem` on Inès's €120.00 pay-back with Camille's manager task: `not_allowed`, the task stays open".
 *
 * Aurore's rule is "manager, then finance lead"; Inès reports to Camille (security-roles.md `reports_to`).
 * Fails first on: the stub (getPayBack answers 501).
 * Fails on the built service if: Marc's approval of the manager task answers anything but not_allowed, or the task
 * leaves `waiting`.
 * Positive control: Camille approves her own manager task (200), and the flow moves on.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { money, readValues } from "../../rig.js";
import { call, expectCode, fileOf, gate, group, lit, ok, person, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS, waitingTask } from "./kit.js";
import type { Rig } from "./kit.js";

const GATE = gate(["approveItem", "createPayBack", "getPayBack", "getPerson", "setPayBackSettings", "submitPayBack", "updatePerson"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("payh04", { fixtures: { "tms-pb-12000": readValues({ supplier: "Fnac", total: money(12000), date: "2026-11-12" }) } });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-016 PAY 4: Marc cannot take Camille's manager step on Inès's €120.00 pay-back", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const ines = await person(rig, g.marc, "Inès Dubois", "member", [g.aurore]);
  await requireServed(rig, g.marc, ["getPayBack", "approveItem", "getPerson"]);
  await ok(rig, g.marc, "setPayBackSettings", { params: { entityId: g.aurore }, body: { payBacksEnabled: true, purchaseEnabled: true, approverRule: "manager_then_finance_lead" } }, "Aurore: manager, then finance lead");
  await ok(rig, g.marc, "updatePerson", { params: { personId: ines.personId }, body: { reportsTo: g.camille.personId } }, "Inès reports to Camille");

  const pb = await ok<{ id: string }>(rig, ines, "createPayBack", { body: { kind: "purchase", values: { merchant: "Fnac", amount: { cents: 12000, currency: "EUR" }, purchaseDate: "2026-11-12", note: null }, receipts: [fileOf("tms-pb-12000")] } }, "Inès creates her pay-back");
  await ok(rig, ines, "submitPayBack", { params: { payBackId: pb.id } }, "Inès submits it");
  const { flowId, taskId } = waitingTask(rig, pb.id);

  const skip = await call(rig, g.marc, "approveItem", { params: { flowId }, body: { taskId, warningsShown: [], checklistTicked: [], asException: false, reason: null } });
  expectCode(skip, "not_allowed", "Marc approves Camille's manager task");
  expect(rig.sql(`SELECT state FROM approval_task WHERE id = ${lit(taskId)}`)[0]?.[0], "the manager task stays open").toBe("waiting");

  await ok(rig, g.camille, "approveItem", { params: { flowId }, body: { taskId, warningsShown: [], checklistTicked: [], asException: false, reason: null } }, "control: Camille approves her own task");
  expect(rig.sql(`SELECT state FROM approval_task WHERE id = ${lit(taskId)}`)[0]?.[0], "control: the manager task is done").toBe("approved");
});
