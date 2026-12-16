/**
 * Protects docs/spec/travel.md section 9, row 10 "A trip repayment closed by the wrong movement":
 * "An incoming €36.00 with a different structured reference must leave Julien's `repayment` in `awaiting_payment`
 * (owned by reimbursements.md; travel tests it from the trip page)."
 *
 * Julien owes €36.00 back from a trip pay-back (`requestRepayment`); the bank read brings €36.00 in with another
 * reference, then €36.00 with his reference; the trip page (`getTrip`) is read after each.
 * Fails first on: the stub (getTrip answers 501).
 * Fails on the built service if: the wrong movement closes or links the repayment.
 * Positive control: the right reference makes it `repaid`.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { gate, group, insert, ok, payBackRow, person, requireServed, RIG_TIMEOUT_MS, runAreaJobs, seedMovement, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import { createTrip } from "./trips.js";
import type { Rig } from "./kit.js";

const GATE = gate(["createTrip", "getTrip", "linkToTrip", "listRepayments", "requestRepayment", "v2-pay-backs"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("trvh10");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

type Repayment = { id: string; state: string; structuredReference: string; movementIds: string[] };

GATE.it("TESTS-MONEY-SPEND-038 TRV 10: €36.00 with another reference leaves Julien's trip repayment waiting", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const julien = await person(rig, g.marc, "Julien Peeters", "member", [g.aurore]);
  const pb = payBackRow(21, g.org, julien.personId, 7200, { kind: "daily_allowance", merchant: null, state: "paid", approvedAt: "2026-11-05T10:00:00+01:00", paidAt: "2026-11-06T10:00:00+01:00" });
  await requireServed(rig, julien, ["getTrip", "listRepayments"]);
  const trip = await createTrip(rig, julien, { entityId: g.aurore, name: "Paris client visit", startDate: "2026-11-03", endDate: "2026-11-04", city: "Paris" });
  const [pbId] = insert(rig, pb);
  await ok(rig, julien, "linkToTrip", { params: { tripId: trip.id }, body: { subjectType: "pay_back", subjectId: pbId!, category: "Per diem" } }, "the allowance joins the trip");
  const rpy = await ok<Repayment>(rig, julien, "requestRepayment", { body: { origin: { type: "pay_back", id: pbId }, amount: { cents: 3600, currency: "EUR" }, reason: "One meal was paid by the client" } }, "Julien owes €36.00 back");
  const reference = (rpy.structuredReference ?? "").replace(/\D/g, "");
  expect(reference, "the repayment has a 12-digit structured reference").toMatch(/^\d{12}$/);
  const fmt = (d: string) => `+++${d.slice(0, 3)}/${d.slice(3, 7)}/${d.slice(7)}+++`;
  const wrongRef = reference === "999999999999" ? "888888888888" : "999999999999";
  const state = async () => (await ok<{ items: Repayment[] }>(rig, g.marc, "listRepayments", { query: { personId: julien.personId } })).items.find((r) => r.id === rpy.id);

  const wrong = seedMovement(rig, 22, { entityId: g.aurore, date: "2026-11-16", direction: "in", cents: 3600, counterparty: "Julien Peeters", reference: fmt(wrongRef) });
  await runAreaJobs(rig, "pay-backs", "2026-11-17");
  const afterWrong = await state();
  expect(afterWrong?.state, "another reference leaves it waiting").toBe("awaiting_payment");
  expect(afterWrong?.movementIds ?? [], "the wrong movement is not linked").not.toContain(wrong);
  const page = JSON.stringify(await ok(rig, julien, "getTrip", { params: { tripId: trip.id } }, "Julien opens the trip page"));
  expect(page.includes(rpy.id), "the trip page shows the repayment").toBe(true);

  seedMovement(rig, 23, { entityId: g.aurore, date: "2026-11-17", direction: "in", cents: 3600, counterparty: "Julien Peeters", reference: fmt(reference) });
  await runAreaJobs(rig, "pay-backs", "2026-11-17");
  expect((await state())?.state, "control: the right reference repays it").toBe("repaid");
});
