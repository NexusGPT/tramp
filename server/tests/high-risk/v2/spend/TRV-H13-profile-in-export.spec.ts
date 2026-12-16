/**
 * Protects docs/spec/travel.md section 9, row 13 "Profile data leaks":
 * "Marc's export of November must contain no birth date or loyalty number of Julien."
 *
 * Julien saves his traveller profile (birth date, a loyalty number) and has a November trip with a hotel payment.
 * Marc downloads the travel spend table (dashboards.md `exportTable`, table key `travel_spend`, travel.md section 4).
 * Fails first on: the stub (getProfile answers 501).
 * Fails on the built service if: the export holds the birth date (in any of three spellings) or the loyalty number.
 * Positive control: the export holds Julien's trip (his name or the trip name).
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { call, expectStatus, gate, group, ok, person, requireServed, RIG_TIMEOUT_MS, seedMovement, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import { createTrip } from "./trips.js";
import type { Rig } from "./kit.js";

const GATE = gate(["createTrip", "exportTable", "getProfile", "getTrip", "linkToTrip", "saveProfile"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("trvh13");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-041 TRV 13: Marc's November export holds no birth date or loyalty number of Julien", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const julien = await person(rig, g.marc, "Julien Peeters", "member", [g.aurore]);
  await requireServed(rig, julien, ["getProfile", "getTrip"]);
  await ok(rig, julien, "saveProfile", { body: { nameOnId: "Julien Peeters", birthDate: "1990-04-12", loyalty: [{ programme: "Flying Blue", number: "FB7731904" }], seatPreference: "aisle", mealPreference: null } }, "Julien saves his profile");
  const trip = await createTrip(rig, julien, { entityId: g.aurore, name: "Lyon client visit", startDate: "2026-11-09", endDate: "2026-11-10", city: "Lyon" });
  const mv = seedMovement(rig, 31, { entityId: g.aurore, date: "2026-11-10", direction: "out", cents: 39600, counterparty: "Hôtel Bellecour" });
  await ok(rig, julien, "linkToTrip", { params: { tripId: trip.id }, body: { subjectType: "movement", subjectId: mv, category: "Lodging" } }, "the hotel joins the trip");

  const exp = await call(rig, g.marc, "exportTable", { params: { tableKey: "travel_spend" }, body: { from: "2026-11-01", to: "2026-11-30" } });
  expectStatus(exp, 200, "Marc downloads November's travel spend");
  let text = exp.text;
  const b64 = (exp.body as { contentBase64?: string } | null)?.contentBase64;
  if (b64) text += Buffer.from(b64, "base64").toString("utf8");
  expect(/Julien|Lyon client visit/.test(text), "control: the export holds Julien's trip").toBe(true);
  for (const secret of ["1990-04-12", "12/04/1990", "12.04.1990", "FB7731904"]) expect(text.includes(secret), `the export holds ${secret}`).toBe(false);
});
