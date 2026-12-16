/**
 * Protects docs/spec/travel.md section 9, row 2 "The map shows where a person is to someone outside scope":
 * "A member with no reports calls `GET /v1/travel/map` on 25 Nov 2026 and must get zero travellers while Julien is in
 * Lyon."
 *
 * The service clock is 25 Nov 2026; Julien's Lyon trip runs 24 to 27 Nov; Julien reports to Camille.
 * Fails first on: the stub (travelMap answers 501).
 * Fails on the built service if: Lina's map (a member of Aurore with no reports) names Julien or his trip.
 * Positive controls: Camille (his manager) and Marc (finance lead) see Julien on the map.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { gate, group, ok, person, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import { createTrip, reportsTo } from "./trips.js";
import type { Rig } from "./kit.js";

const GATE = gate(["createTrip", "getPerson", "getTrip", "travelMap", "updatePerson"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("trvh02", { envExtra: { TRAMP_TODAY: "2026-11-25" } });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-030 TRV 2: a member with no reports sees no traveller on the map while Julien is in Lyon", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const julien = await person(rig, g.marc, "Julien Peeters", "member", [g.aurore]);
  const lina = await person(rig, g.marc, "Lina Vermeulen", "member", [g.aurore]);
  await requireServed(rig, g.marc, ["travelMap", "getTrip", "getPerson"]);
  await reportsTo(rig, g.marc, julien.personId, g.camille.personId);
  const trip = await createTrip(rig, julien, { entityId: g.aurore, name: "Lyon client visit", startDate: "2026-11-24", endDate: "2026-11-27", city: "Lyon" });

  const names = (body: unknown) => {
    const t = JSON.stringify(body);
    return t.includes(julien.personId) || t.includes(trip.id) || t.includes("Julien");
  };
  for (const [label, who] of [["Camille (his manager)", g.camille], ["Marc (finance lead)", g.marc]] as const) {
    expect(names(await ok(rig, who, "travelMap", { query: { date: "2026-11-25" } }, `control: ${label} opens the map`)), `control: ${label} sees Julien`).toBe(true);
  }
  expect(names(await ok(rig, lina, "travelMap", { query: { date: "2026-11-25" } }, "Lina opens the map")), "Lina's map names Julien or his trip").toBe(false);
});
