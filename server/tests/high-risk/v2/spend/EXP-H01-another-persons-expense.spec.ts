/**
 * Protects docs/spec/expenses.md section 9, row H1 "An employee sees another person's expense":
 * "Lucas calls `GET /v1/expenses/{Sophie's Brasserie expense id}`: answer `not_found`, same body as a missing id."
 *
 * Fails first on: the stub (getExpense answers 501 not_built).
 * Fails on the built service if: the expense answers 200 or 403 to Lucas, or its body differs from a missing id's.
 * Positive controls: Sophie reads her own expense (200, her id); Marc (finance lead) reads it too. A service that
 * answers 404 to everyone fails the controls.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { call, expectCode, expenseRow, gate, group, insert, missingId, ok, person, requireServed, RIG_TIMEOUT_MS, seedMovement, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import type { Rig } from "./kit.js";

const GATE = gate(["getExpense"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("exph01");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-001 EXP H1: Lucas gets not_found for Sophie's expense, the same answer as a missing id", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const lucas = await person(rig, g.marc, "Lucas Martin", "member", [g.aurore]);
  const sophie = await person(rig, g.marc, "Sophie Lambert", "member", [g.aurore]);
  const mv = seedMovement(rig, 1, { entityId: g.aurore, date: "2026-11-14", direction: "out", cents: 8640, counterparty: "Brasserie du Parc" });
  const expense = expenseRow(1, g.org, mv, sophie.personId);

  await requireServed(rig, sophie, ["getExpense"]);
  const [expId] = insert(rig, expense);

  const own = await ok<{ id: string }>(rig, sophie, "getExpense", { params: { expenseId: expId! } }, "control: Sophie reads her own expense");
  expect(own.id, "control: Sophie's answer is her expense").toBe(expId);
  await ok(rig, g.marc, "getExpense", { params: { expenseId: expId! } }, "control: Marc (finance lead) reads it");

  const real = await call(rig, lucas, "getExpense", { params: { expenseId: expId! } });
  const missing = await call(rig, lucas, "getExpense", { params: { expenseId: missingId("exp") } });
  expectCode(real, "not_found", "Lucas asks for Sophie's expense");
  expectCode(missing, "not_found", "control: Lucas asks for an id that does not exist");
  expect(real.text.split(expId!).join("<id>"), "Lucas's answer equals the answer for a missing id").toBe(missing.text.split(missingId("exp")).join("<id>"));
});
