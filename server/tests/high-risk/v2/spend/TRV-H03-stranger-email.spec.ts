/**
 * Protects docs/spec/travel.md section 9, row 3 "A forwarded email from a stranger attaches to a person's trip":
 * "An email forwarded from `x@unknown.example` naming Julien must create no segment on his trip; its `intake_mail`
 * outcome is `refused_unknown_sender`."
 *
 * The mail arrives as an `intake_mail` row on Aurore's booking address (extension.md; no inbound mail seam in the
 * contract, so the row is written as the mailbox read would write it); then the travel jobs run.
 * Fails first on: the stub (getTrip answers 501).
 * Fails on the built service if: a segment appears on Julien's trip, or the outcome is anything but
 * `refused_unknown_sender`.
 * Positive control: the mail is processed (its outcome is set by the jobs).
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { countOf, gate, group, insertMail, lit, mailRow, person, requireServed, RIG_TIMEOUT_MS, runAreaJobs, startSpendRig, TEST_TIMEOUT_MS, tid } from "./kit.js";
import { createTrip } from "./trips.js";
import type { Rig } from "./kit.js";

const GATE = gate(["createTrip", "getTrip", "v2-travel"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("trvh03");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-031 TRV 3: a booking mail from an unknown sender adds nothing to Julien's trip and is refused", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const julien = await person(rig, g.marc, "Julien Peeters", "member", [g.aurore]);
  await requireServed(rig, julien, ["getTrip"]);
  const mail = mailRow(rig, 11, g.org, g.aurore, { purpose: "bookings", sender: "x@unknown.example", subject: "Fwd: Hotel booking for Julien Peeters, Lyon 26-27 Nov" });
  const trip = await createTrip(rig, julien, { entityId: g.aurore, name: "Lyon client visit", startDate: "2026-11-26", endDate: "2026-11-27", city: "Lyon" });
  expect(trip.id, "control: Julien's trip exists").toMatch(/^trp_/);
  const segments = () => countOf(rig, "SELECT count(*) FROM trip_segment");
  const before = segments();
  insertMail(rig, mail);

  await runAreaJobs(rig, "travel", "2026-11-17");
  const outcome = rig.sql(`SELECT outcome FROM intake_mail WHERE id = ${lit(tid("iml", 11))}`)[0]?.[0];
  expect(outcome, "control: the jobs processed the mail").toBeTruthy();
  expect(outcome, "the stranger's mail is refused").toBe("refused_unknown_sender");
  expect(segments(), "no new segment anywhere, so none on Julien's trip").toBe(before);
  expect(countOf(rig, `SELECT count(*) FROM trip_segment WHERE intake_mail_id = ${lit(tid("iml", 11))}`), "no segment from that mail").toBe(0);
});
