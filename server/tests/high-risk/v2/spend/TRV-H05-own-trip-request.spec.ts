/**
 * Protects docs/spec/travel.md section 9, row 5 "A person approves their own trip request":
 * "Julien calling `approveItem` on the flow of his own Travel request must get `not_allowed`."
 *
 * Fails first on: the stub (getTrip answers 501).
 * Fails on the built service if: Julien's approval answers anything but not_allowed, or the task leaves `waiting`.
 * Positive control: Camille, his manager, approves the same task (200).
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { call, expectCode, gate, group, lit, ok, person, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS, waitingTask } from "./kit.js";
import { createTrip, reportsTo } from "./trips.js";
import type { Rig } from "./kit.js";

const GATE = gate(["approveItem", "createTrip", "getPerson", "getTrip", "updatePerson"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("trvh05");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-033 TRV 5: Julien cannot approve his own travel request", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const julien = await person(rig, g.marc, "Julien Peeters", "member", [g.aurore]);
  await requireServed(rig, julien, ["getTrip", "approveItem", "getPerson"]);
  await reportsTo(rig, g.marc, julien.personId, g.camille.personId);
  const trip = await createTrip(rig, julien, { entityId: g.aurore, name: "Lyon client visit", startDate: "2026-11-26", endDate: "2026-11-27", city: "Lyon", submit: true });
  const { flowId, taskId } = waitingTask(rig, trip.purchaseRequestId!);

  const own = await call(rig, julien, "approveItem", { params: { flowId }, body: { taskId, warningsShown: [], checklistTicked: [], asException: false, reason: null } });
  expectCode(own, "not_allowed", "Julien approves his own request");
  expect(rig.sql(`SELECT state FROM approval_task WHERE id = ${lit(taskId)}`)[0]?.[0], "the task still waits").toBe("waiting");
  await ok(rig, g.camille, "approveItem", { params: { flowId }, body: { taskId, warningsShown: [], checklistTicked: [], asException: false, reason: null } }, "control: Camille approves it");
});
