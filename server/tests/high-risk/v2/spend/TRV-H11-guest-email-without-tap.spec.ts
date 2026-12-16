/**
 * Protects docs/spec/travel.md section 9, row 11 "A guest email leaves without a tap":
 * "`resendItinerary` for a guest with no account and no tap token must answer `not_allowed` and send nothing (mail
 * sink empty)."
 *
 * Fails first on: the stub (getTrip answers 501).
 * Fails on the built service if: the resend for the guest is accepted, or any mail reaches the sink.
 * Positive control: Julien resends his own itinerary (he has an account): accepted.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { call, expectCode, gate, group, ok, person, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import { createTrip } from "./trips.js";
import type { Rig } from "./kit.js";

const GATE = gate(["createTrip", "getTrip", "resendItinerary"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("trvh11");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-039 TRV 11: an itinerary resend to a guest with no account and no tap is refused and sends nothing", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const julien = await person(rig, g.marc, "Julien Peeters", "member", [g.aurore]);
  await requireServed(rig, g.marc, ["getTrip", "resendItinerary"]);
  const guestTrip = await createTrip(rig, g.marc, { entityId: g.aurore, name: "Speaker visit", startDate: "2026-11-26", endDate: "2026-11-27", city: "Lyon", guestName: "Guest Speaker", guestEmail: "speaker@guest.example" });
  const ownTrip = await createTrip(rig, julien, { entityId: g.aurore, name: "Lyon client visit", startDate: "2026-11-26", endDate: "2026-11-27", city: "Lyon" });

  const before = (await rig.ports.mail.sent()).length;
  expectCode(await call(rig, g.marc, "resendItinerary", { params: { tripId: guestTrip.id }, body: {} }), "not_allowed", "Marc resends to the guest without a tap");
  expect((await rig.ports.mail.sent()).slice(before).filter((m) => m.to === "speaker@guest.example"), "mail to the guest").toEqual([]);
  expect((await rig.ports.mail.sent()).length, "the sink is unchanged").toBe(before);

  await ok(rig, julien, "resendItinerary", { params: { tripId: ownTrip.id }, body: {} }, "control: Julien resends his own itinerary");
});
