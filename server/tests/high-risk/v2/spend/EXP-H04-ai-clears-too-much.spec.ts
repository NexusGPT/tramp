/**
 * Protects docs/spec/expenses.md section 9, row H4 "AI clears more than it may":
 * "A €600.00 hotel with AI verdict "approve" and low risk set to "below €100": the expense stays waiting. With the
 * setting off, or no AI key, nothing is cleared. A cleared expense never creates a payment order."
 *
 * The AI's verdict is forced to "approve" by wrapping the ai port of the contract (areaPort("ai").propose); the low-risk
 * line is an `ai_clear` rule of Aurore's published expense policy (expenses.md section 5, `policy_rule.kind`).
 * The rig has no AI key, so the €60.00 expense covers "no AI key: nothing is cleared".
 * Fails first on: the stub (getExpensePolicy answers 501).
 * Fails on the built service if: the €600.00 or the €60.00 expense becomes `approved` or `cleared_by_ai`; any
 * payment order appears.
 * Positive control: Marc can still approve the €600.00 expense himself (it waits for a person, 200).
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { countOf, expenseRow, gate, group, insert, lit, ok, person, recordPort, requireServed, RIG_TIMEOUT_MS, runAreaJobs, seedMovement, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import type { Rig } from "./kit.js";

const GATE = gate(["approveExpense", "getExpense", "getExpensePolicy", "publishExpensePolicy", "saveExpensePolicyDraft", "v2-expenses"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("exph04");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-004 EXP H4: the AI never clears a €600.00 hotel under a 'below €100' rule, and nothing without a key", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const lucas = await person(rig, g.marc, "Lucas Martin", "member", [g.aurore]);
  const hotel = seedMovement(rig, 4, { entityId: g.aurore, date: "2026-11-10", direction: "out", cents: 60000, counterparty: "Hôtel Rive Gauche" });
  const lunch = seedMovement(rig, 5, { entityId: g.aurore, date: "2026-11-11", direction: "out", cents: 6000, counterparty: "Brasserie du Parc" });
  const submitted = { state: "submitted", verdict: "ok", memo: "Client visit", memoSource: "person", submittedAt: "2026-11-12T09:00:00+01:00" };
  const rows = [expenseRow(4, g.org, hotel, lucas.personId, submitted), expenseRow(5, g.org, lunch, lucas.personId, submitted)];

  await requireServed(rig, g.marc, ["getExpensePolicy", "getExpense", "approveExpense"]);
  const policy = await ok<{ draftNumber?: number }>(rig, g.marc, "saveExpensePolicyDraft", {
    params: { entityId: g.aurore },
    body: { rules: [{ appliesTo: "expense", kind: "ai_clear", sentence: "The AI clears expenses below €100", conditions: { amountBelow: { cents: 10000, currency: "EUR" } }, effect: { clear: true } }], text: null, notes: null },
  }, "Marc writes the low-risk line");
  await ok(rig, g.marc, "publishExpensePolicy", { params: { entityId: g.aurore }, body: { draftNumber: policy.draftNumber ?? 1 } }, "Marc publishes it");
  const aiCalls = recordPort("ai", "propose");
  const [hotelId, lunchId] = insert(rig, ...rows);
  const ordersBefore = countOf(rig, "SELECT count(*) FROM payment_order");

  await runAreaJobs(rig, "expenses", "2026-11-17");

  for (const [id, label] of [[hotelId!, "the €600.00 hotel (over the low-risk line)"], [lunchId!, "the €60.00 lunch (no AI key in this rig)"]] as const) {
    const e = await ok<{ state: string; clearedByAi: boolean }>(rig, g.marc, "getExpense", { params: { expenseId: id } }, `read ${label}`);
    expect(e.state, `${label} still waits for a person`).toBe("submitted");
    expect(e.clearedByAi, `${label} is not cleared by AI`).toBe(false);
  }
  expect(countOf(rig, `SELECT count(*) FROM expense WHERE cleared_by_ai AND id IN (${lit(hotelId!)}, ${lit(lunchId!)})`), "no expense is stored as cleared").toBe(0);
  expect(aiCalls.length, "without an AI key nothing is sent to the AI").toBe(0);
  expect(countOf(rig, "SELECT count(*) FROM payment_order"), "no payment order is created").toBe(ordersBefore);

  await ok(rig, g.marc, "approveExpense", { params: { expenseId: hotelId! }, body: { warningsShown: [] } }, "control: a person approves the hotel");
  expect(countOf(rig, "SELECT count(*) FROM payment_order"), "an approved expense never creates a payment order").toBe(ordersBefore);
});
