/**
 * Protects docs/spec/expenses.md section 9, row H2 "Someone approves their own expense":
 * "Inès's own €52.00 taxi expense: `POST …/approve` by Inès answers `not_allowed`, even when she is the step's approver."
 *
 * Inès is a finance lead here, so she holds the review right and would be an approver of any step.
 * Fails first on: the stub (approveExpense answers 501).
 * Fails on the built service if: Inès's approval answers 200, or the expense leaves `submitted` after it.
 * Positive control: Marc, another finance lead, approves the same expense (200, state `approved`).
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { call, expectCode, expenseRow, gate, group, insert, ok, person, requireServed, RIG_TIMEOUT_MS, seedMovement, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import type { Rig } from "./kit.js";

const GATE = gate(["approveExpense", "getExpense"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("exph02");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-002 EXP H2: Inès cannot approve her own €52.00 taxi expense, even holding the review right", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const ines = await person(rig, g.marc, "Inès Dubois", "finance_lead");
  const mv = seedMovement(rig, 2, { entityId: g.aurore, date: "2026-11-13", direction: "out", cents: 5200, counterparty: "Taxis Verts" });
  const expense = expenseRow(2, g.org, mv, ines.personId, { state: "submitted", verdict: "ok", memo: "Taxi to the bank", memoSource: "person", submittedAt: "2026-11-13T18:00:00+01:00" });

  await requireServed(rig, ines, ["getExpense", "approveExpense"]);
  const [id] = insert(rig, expense);

  const own = await call(rig, ines, "approveExpense", { params: { expenseId: id! }, body: { warningsShown: [] } });
  expectCode(own, "not_allowed", "Inès approves her own expense");
  const after = await ok<{ state: string }>(rig, g.marc, "getExpense", { params: { expenseId: id! } }, "read the expense after Inès's try");
  expect(after.state, "the expense still waits for another person").toBe("submitted");

  await ok(rig, g.marc, "approveExpense", { params: { expenseId: id! }, body: { warningsShown: [] } }, "control: Marc approves it");
  const done = await ok<{ state: string }>(rig, g.marc, "getExpense", { params: { expenseId: id! } }, "read the expense after Marc's approval");
  expect(done.state, "control: another person's approval lands").toBe("approved");
});
