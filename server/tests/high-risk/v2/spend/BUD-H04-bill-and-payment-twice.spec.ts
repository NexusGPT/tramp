/**
 * Protects docs/spec/budgets.md section 9, row 4 "A bill and its payment counted twice, so an approver is wrongly
 * blocked or a budget owner wrongly alerted":
 * "Delvaux €1,633.46 approved, then its paired payment read from the bank: the 6130 November actual must be €2,113.46,
 * not €3,746.92."
 *
 * The 6130 line already holds a €480.00 movement. The Delvaux bill of the demo seed is approved by Camille and Marc
 * (version 1 approvals), mapped to the line, then its payment comes in from the bank with the bill's reference, the
 * budgets jobs run, and the payment is mapped to the same line too.
 * Fails first on: the stub (getBudgetLine answers 501).
 * Fails on the built service if: the November actual of the line is not €2,113.46.
 * Positive control: before the payment, the actual already holds €480.00 + €1,633.46.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { expectStatus, gate, group, lit, ok, requireServed, RIG_TIMEOUT_MS, runAreaJobs, seedMovement, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import { makeBudget } from "./budgets.js";
import type { Rig } from "./kit.js";

const GATE = gate(["activateBudget", "createBudgetDraft", "editBudgetLines", "getBudgetLine", "listBudgetLines", "mapToBudgetLine", "v2-budgets"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("budh04");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

const actual = (line: unknown) => (line as { actual?: { cents?: number } }).actual?.cents;

GATE.it("TESTS-MONEY-SPEND-045 BUD 4: an approved Delvaux bill and its paid movement count once in the 6130 actual", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  await requireServed(rig, g.marc, ["getBudgetLine", "listBudgetLines"]);
  const b = await makeBudget(rig, g.marc, [{ key: "l6130", path: ["Centre Aurore", "6130 Transport"], novemberCents: 400000 }]);
  const earlier = seedMovement(rig, 42, { entityId: g.aurore, date: "2026-11-05", direction: "out", cents: 48000, counterparty: "Total Energies" });
  await ok(rig, g.marc, "mapToBudgetLine", { body: { items: [{ subjectType: "movement", subjectId: earlier }], lineId: b.line.l6130 } }, "map the €480.00 movement");

  const bill = rig.sql("SELECT b.id, coalesce(b.reference, b.number) FROM bill b JOIN supplier s ON s.id = b.supplier_id WHERE s.name LIKE 'Delvaux%' AND b.total_cents = 163346")[0];
  expect(bill, "the demo seed holds the Delvaux bill of €1,633.46").toBeDefined();
  for (const who of [g.camille, g.marc]) expectStatus(await rig.call("POST", `/v1/bills/${bill![0]}/approve`, { token: who.token, body: { warningsShown: ["new_bank_account"] } }), 200, "approve the Delvaux bill");
  const lineOfBill = rig.sql(`SELECT id FROM bill_line WHERE bill_id = ${lit(bill![0]!)} ORDER BY position LIMIT 1`)[0]?.[0];
  await ok(rig, g.marc, "mapToBudgetLine", { body: { items: [lineOfBill ? { subjectType: "bill_line", subjectId: lineOfBill } : { subjectType: "bill", subjectId: bill![0] }], lineId: b.line.l6130 } }, "map the Delvaux bill");
  expect(actual(await ok(rig, g.marc, "getBudgetLine", { params: { lineId: b.line.l6130! }, query: { period: "2026-11" } })), "control: €480.00 + €1,633.46 before the payment").toBe(211346);

  // The bank read brings the bill's payment: same supplier, same amount, the bill's reference (version 1 matching).
  const paid = seedMovement(rig, 43, { entityId: g.aurore, date: "2026-11-16", direction: "out", cents: 163346, counterparty: "Delvaux Transport", reference: bill![1]! });
  await runAreaJobs(rig, "budgets", "2026-11-17");
  await ok(rig, g.marc, "mapToBudgetLine", { body: { items: [{ subjectType: "movement", subjectId: paid }], lineId: b.line.l6130 } }, "map the paid movement");
  expect(actual(await ok(rig, g.marc, "getBudgetLine", { params: { lineId: b.line.l6130! }, query: { period: "2026-11" } })), "the 6130 November actual counts the bill once").toBe(211346);
});
