/**
 * Protects docs/spec/travel.md section 9, row 6 "An assistant approves for the person they act for":
 * "Sofia, with `acts_for` Julien, files his request and calls `approveItem`: must get `not_allowed`."
 *
 * Sofia is a finance lead here, so she would be eligible for the request's step by her role alone.
 * Fails first on: the stub (getTrip answers 501).
 * Fails on the built service if: Sofia's approval answers anything but not_allowed, or the task leaves `waiting`.
 * Positive control: the request is filed for Julien (its trip's traveller is Julien) and its task waits.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { call, expectCode, gate, group, lit, ok, person, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS, waitingTask } from "./kit.js";
import { createTrip } from "./trips.js";
import type { Rig } from "./kit.js";

const GATE = gate(["addActsFor", "approveItem", "createTrip", "getTrip", "listActsFor"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("trvh06");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-034 TRV 6: Sofia, acting for Julien, cannot approve the request she filed for him", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const julien = await person(rig, g.marc, "Julien Peeters", "member", [g.aurore]);
  const sofia = await person(rig, g.marc, "Sofia Martin", "finance_lead");
  await requireServed(rig, g.marc, ["getTrip", "approveItem", "listActsFor"]);
  await ok(rig, g.marc, "addActsFor", { params: { personId: sofia.personId }, body: { forPersonId: julien.personId } }, "Sofia acts for Julien");
  const trip = await createTrip(rig, sofia, { entityId: g.aurore, name: "Lyon client visit", startDate: "2026-11-26", endDate: "2026-11-27", city: "Lyon", submit: true, actsForId: julien.personId });
  const read = await ok<{ travellerPersonId: string }>(rig, g.marc, "getTrip", { params: { tripId: trip.id } });
  expect(read.travellerPersonId, "control: the request is Julien's").toBe(julien.personId);
  const { flowId, taskId } = waitingTask(rig, trip.purchaseRequestId!);

  const self = await call(rig, sofia, "approveItem", { params: { flowId }, body: { taskId, warningsShown: [], checklistTicked: [], asException: false, reason: null } });
  expectCode(self, "not_allowed", "Sofia approves the request she filed for Julien");
  expect(rig.sql(`SELECT state FROM approval_task WHERE id = ${lit(taskId)}`)[0]?.[0], "the task still waits").toBe("waiting");
});
