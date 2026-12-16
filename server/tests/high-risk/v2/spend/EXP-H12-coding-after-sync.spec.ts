/**
 * Protects docs/spec/expenses.md section 9, row H12 "A coding changes after sync":
 * "A synced expense: `PATCH` with a new ledger account answers `conflict`; the memo change is saved and marked
 * "changed after sync"."
 *
 * Fails first on: the stub (updateExpense answers 501).
 * Fails on the built service if: the ledger account change is accepted; the memo change is refused or not marked.
 * Positive control: the memo change itself (200, memo saved, `changedAfterSync` true).
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { call, expectCode, expenseRow, gate, group, insert, ok, person, requireServed, RIG_TIMEOUT_MS, seedMovement, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import type { Rig } from "./kit.js";

const GATE = gate(["getExpense", "updateExpense"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("exph12");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-012 EXP H12: a synced expense refuses a new ledger account and marks a memo change", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const lucas = await person(rig, g.marc, "Lucas Martin", "member", [g.aurore]);
  const mv = seedMovement(rig, 14, { entityId: g.aurore, date: "2026-11-02", direction: "out", cents: 8900, counterparty: "SNCB Europe" });
  const synced = expenseRow(12, g.org, mv, lucas.personId, { state: "approved", verdict: "ok", memo: "Train to Paris", memoSource: "person", submittedAt: "2026-11-03T09:00:00+01:00", syncedAt: "2026-11-05T02:00:00+01:00" });

  await requireServed(rig, g.marc, ["getExpense", "updateExpense"]);
  const [id] = insert(rig, synced);

  const ledger = await call(rig, g.marc, "updateExpense", { params: { expenseId: id! }, body: { codings: [{ field: "ledger_account", value: "6140" }] } });
  expectCode(ledger, "conflict", "Marc changes the ledger account of the synced expense");

  await ok(rig, lucas, "updateExpense", { params: { expenseId: id! }, body: { memo: "Train to Paris, client visit" } }, "control: Lucas changes the memo");
  const after = await ok<{ memo: string; changedAfterSync: boolean }>(rig, g.marc, "getExpense", { params: { expenseId: id! } }, "read the expense");
  expect(after.memo, "the memo change is saved").toBe("Train to Paris, client visit");
  expect(after.changedAfterSync, "the expense is marked changed after sync").toBe(true);
});
