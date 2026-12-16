/**
 * Protects docs/spec/travel.md section 9, row 8 "The allowance is paid twice":
 * "A second daily allowance pay-back with the Paris trip while the first is live must answer `conflict`; one pay-back
 * exists."
 *
 * The allowance is reimbursements.md `createPayBack` with kind `daily_allowance` and the trip (travel.md section 6).
 * Fails first on: the stub (getTrip answers 501).
 * Fails on the built service if: the second allowance is accepted, or two allowance pay-backs exist for the trip.
 * Positive control: the first allowance is created (201).
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { call, countOf, expectCode, gate, group, lit, ok, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import { createTrip } from "./trips.js";
import type { Rig } from "./kit.js";

const GATE = gate(["createPayBack", "createTrip", "getPayBack", "getTrip"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("trvh08");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-036 TRV 8: a second daily allowance for the Paris trip answers conflict and one exists", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  await requireServed(rig, g.camille, ["getTrip", "getPayBack"]);
  const trip = await createTrip(rig, g.camille, { entityId: g.aurore, name: "Paris client visit", startDate: "2026-11-03", endDate: "2026-11-04", city: "Paris" });
  const body = { kind: "daily_allowance", values: { tripId: trip.id, country: "FR", from: "2026-11-03", to: "2026-11-04" }, receipts: [] };

  const first = await ok<{ id: string }>(rig, g.camille, "createPayBack", { body }, "control: the first allowance");
  expectCode(await call(rig, g.camille, "createPayBack", { body }), "conflict", "the second allowance for the same trip");
  const allowances = countOf(rig, `SELECT count(*) FROM pay_back WHERE kind = 'daily_allowance' AND payee_person_id = ${lit(g.camille.personId)} AND state NOT IN ('rejected', 'cancelled')`);
  expect(allowances, "one live allowance pay-back").toBe(1);
  expect(first.id).toMatch(/^pb_/);
});
