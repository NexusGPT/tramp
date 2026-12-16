/**
 * Protects docs/spec/travel.md section 9, row 9 "One booking paid twice (card and pay-back)":
 * "Julien's €396.00 Lyon hotel on a movement and in a pay-back must appear in Paid twice."
 *
 * The movement is Aurore's card payment to the hotel; the pay-back is Julien's own request for the same night; both are
 * linked to his Lyon trip. Paid twice is version 1's duplicates list (`GET /v1/duplicates`).
 * Fails first on: the stub (getTrip answers 501).
 * Fails on the built service if: no duplicate names both the movement and the pay-back.
 * Positive control: an unrelated €50.00 pay-back of Julien's is not in Paid twice.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { money, readValues } from "../../rig.js";
import { expectStatus, fileOf, gate, group, ok, person, requireServed, RIG_TIMEOUT_MS, runAreaJobs, seedMovement, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import { createTrip } from "./trips.js";
import type { Rig } from "./kit.js";

const GATE = gate(["createPayBack", "createTrip", "getPayBack", "getTrip", "linkToTrip", "submitPayBack"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("trvh09", {
    fixtures: { "tms-hotel-396": readValues({ supplier: "Hôtel Bellecour", total: money(39600), date: "2026-11-10" }), "tms-books-50": readValues({ supplier: "Fnac", total: money(5000), date: "2026-11-10" }) },
  });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-037 TRV 9: Julien's €396.00 hotel paid by card and asked back appears in Paid twice", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const julien = await person(rig, g.marc, "Julien Peeters", "member", [g.aurore]);
  await requireServed(rig, julien, ["getTrip", "getPayBack"]);
  const trip = await createTrip(rig, julien, { entityId: g.aurore, name: "Lyon client visit", startDate: "2026-11-09", endDate: "2026-11-10", city: "Lyon" });
  const mv = seedMovement(rig, 21, { entityId: g.aurore, date: "2026-11-10", direction: "out", cents: 39600, counterparty: "Hôtel Bellecour" });
  await ok(rig, julien, "linkToTrip", { params: { tripId: trip.id }, body: { subjectType: "movement", subjectId: mv, category: "Lodging" } }, "the card payment joins the trip");
  const pb = await ok<{ id: string }>(rig, julien, "createPayBack", { body: { kind: "purchase", values: { merchant: "Hôtel Bellecour", amount: { cents: 39600, currency: "EUR" }, purchaseDate: "2026-11-10", note: "Lyon hotel" }, receipts: [fileOf("tms-hotel-396")] } }, "Julien asks the hotel back");
  await ok(rig, julien, "submitPayBack", { params: { payBackId: pb.id } });
  await ok(rig, julien, "linkToTrip", { params: { tripId: trip.id }, body: { subjectType: "pay_back", subjectId: pb.id, category: "Lodging" } }, "the pay-back joins the trip");
  const other = await ok<{ id: string }>(rig, julien, "createPayBack", { body: { kind: "purchase", values: { merchant: "Fnac", amount: { cents: 5000, currency: "EUR" }, purchaseDate: "2026-11-10", note: null }, receipts: [fileOf("tms-books-50")] } }, "an unrelated pay-back");

  for (const area of ["pay-backs", "travel"]) await runAreaJobs(rig, area, "2026-11-17");
  const dups = await rig.call("GET", "/v1/duplicates", { token: g.marc.token });
  expectStatus(dups, 200, "Marc opens Paid twice");
  const items = ((dups.body as { items?: unknown[] }).items ?? []).map((d) => JSON.stringify(d));
  expect(items.filter((d) => d.includes(mv) && d.includes(pb.id)).length, "one Paid twice item names the movement and the pay-back").toBe(1);
  expect(items.filter((d) => d.includes(other.id)).length, "control: the unrelated pay-back is not in Paid twice").toBe(0);
});
