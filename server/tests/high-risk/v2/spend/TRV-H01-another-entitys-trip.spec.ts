/**
 * Protects docs/spec/travel.md section 9, row 1 "A trip shows another entity's traveller":
 * "A member of Cobalt calls `GET /v1/trips/trp_lyon2611` of Aurore and must get `not_found`, not the trip."
 *
 * Fails first on: the stub (getTrip answers 501).
 * Fails on the built service if: the Cobalt member gets 200 or 403, or a body unlike a missing id's.
 * Positive controls: Julien (the traveller, Aurore) and Marc (finance lead) read the trip.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { call, expectCode, gate, group, missingId, ok, person, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import { createTrip } from "./trips.js";
import type { Rig } from "./kit.js";

const GATE = gate(["createTrip", "getTrip"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("trvh01");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-029 TRV 1: a Cobalt member gets not_found for Aurore's Lyon trip", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const julien = await person(rig, g.marc, "Julien Peeters", "member", [g.aurore]);
  const cobaltMember = await person(rig, g.marc, "Yara Cobalt", "member", [g.cobalt]);
  await requireServed(rig, julien, ["getTrip"]);
  const trip = await createTrip(rig, julien, { entityId: g.aurore, name: "Lyon client visit", startDate: "2026-11-26", endDate: "2026-11-27", city: "Lyon" });

  expect((await ok<{ id: string }>(rig, julien, "getTrip", { params: { tripId: trip.id } }, "control: Julien reads his trip")).id).toBe(trip.id);
  await ok(rig, g.marc, "getTrip", { params: { tripId: trip.id } }, "control: Marc reads it");
  const real = await call(rig, cobaltMember, "getTrip", { params: { tripId: trip.id } });
  const missing = await call(rig, cobaltMember, "getTrip", { params: { tripId: missingId("trp") } });
  expectCode(real, "not_found", "the Cobalt member asks for Aurore's trip");
  expect(real.text.split(trip.id).join("<id>"), "the answer equals a missing id's").toBe(missing.text.split(missingId("trp")).join("<id>"));
});
