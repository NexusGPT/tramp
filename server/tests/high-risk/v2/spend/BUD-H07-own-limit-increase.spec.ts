/**
 * Protects docs/spec/budgets.md section 9, row 7 "A person approves their own limit increase":
 * "Lina requests +€100.00 and calls the approve request of the engine on it herself: `not_allowed`."
 *
 * Lina is a finance lead here, so her role alone would make her eligible for the increase's step.
 * Fails first on: the stub (getLimit answers 501).
 * Fails on the built service if: Lina's approval answers anything but not_allowed, or the limit's amount rises.
 * Positive control: Marc approves the same task (200).
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { call, expectCode, gate, group, lit, ok, person, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS, waitingTask } from "./kit.js";
import { makeLimit } from "./budgets.js";
import type { Rig } from "./kit.js";

const GATE = gate(["approveItem", "createLimit", "getLimit", "requestLimitIncrease"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("budh07");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-048 BUD 7: Lina cannot approve her own +€100.00 limit increase", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const lina = await person(rig, g.marc, "Lina Vermeulen", "finance_lead");
  await requireServed(rig, g.marc, ["getLimit", "approveItem"]);
  const fuel = await makeLimit(rig, g.marc, { name: "Aurore fuel", entityId: g.aurore, cents: 20000, memberIds: [lina.personId], ownerId: lina.personId });
  const inc = await ok<{ id: string }>(rig, lina, "requestLimitIncrease", { params: { limitId: fuel }, body: { amount: { cents: 10000, currency: "EUR" }, reason: "More driving in December" } }, "Lina asks +€100.00");
  const { flowId, taskId } = waitingTask(rig, inc.id);

  expectCode(await call(rig, lina, "approveItem", { params: { flowId }, body: { taskId, warningsShown: [], checklistTicked: [], asException: false, reason: null } }), "not_allowed", "Lina approves her own increase");
  expect(rig.sql(`SELECT state FROM approval_task WHERE id = ${lit(taskId)}`)[0]?.[0], "the task still waits").toBe("waiting");
  expect((await ok<{ amount: { cents: number } }>(rig, g.marc, "getLimit", { params: { limitId: fuel } })).amount.cents, "the limit is unchanged").toBe(20000);
  await ok(rig, g.marc, "approveItem", { params: { flowId }, body: { taskId, warningsShown: [], checklistTicked: [], asException: false, reason: null } }, "control: Marc approves it");
});
