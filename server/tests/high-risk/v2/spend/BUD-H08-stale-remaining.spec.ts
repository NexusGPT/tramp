/**
 * Protects docs/spec/budgets.md section 9, row 8 "A budget step skipped by a stale number":
 * "A bill on a line at 19% remaining must get the budget owner step even when the line's amounts were read 1 minute
 * earlier at 24%: the engine reads the remaining percent at submission, never a cached value."
 *
 * The line plans €1,000.00; €760.00 is spent (24% left) and read; then €50.00 more is spent (19% left); then an item
 * mapped to the line is submitted. The flow's `budget_snapshot` (approvals.md, written once at submission) is what the
 * engine decided on. A pay-back stands in for the bill (the same `budgets.snapshotFor` port serves both).
 * Fails first on: the stub (getBudgetLine answers 501).
 * Fails on the built service if: the snapshot holds 24% (or anything but 19%).
 * Positive control: the read before the last spend shows 24%.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { money, readValues } from "../../rig.js";
import { fileOf, gate, group, lit, ok, person, requireServed, RIG_TIMEOUT_MS, seedMovement, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import { makeBudget } from "./budgets.js";
import type { Rig } from "./kit.js";

const GATE = gate(["activateBudget", "createBudgetDraft", "createPayBack", "editBudgetLines", "getBudgetLine", "getPayBack", "listBudgetLines", "mapToBudgetLine", "submitPayBack"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("budh08", { fixtures: { "tms-pb-3000": readValues({ supplier: "Fnac", total: money(3000), date: "2026-11-12" }) } });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

const percentIn = (x: unknown) => Number(JSON.stringify(x).match(/"remaining_?[Pp]ercent"\s*:\s*(\d+(?:\.\d+)?)/)?.[1]);

GATE.it("TESTS-MONEY-SPEND-049 BUD 8: the approval reads 19% left at submission, never the 24% read a minute earlier", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const ines = await person(rig, g.marc, "Inès Dubois", "member", [g.aurore]);
  await requireServed(rig, g.marc, ["getBudgetLine", "listBudgetLines", "getPayBack"]);
  const b = await makeBudget(rig, g.marc, [{ key: "l", path: ["Centre Aurore", "6130 Transport"], novemberCents: 100000 }]);
  const spent = seedMovement(rig, 51, { entityId: g.aurore, date: "2026-11-05", direction: "out", cents: 76000, counterparty: "Delvaux Transport" });
  await ok(rig, g.marc, "mapToBudgetLine", { body: { items: [{ subjectType: "movement", subjectId: spent }], lineId: b.line.l } }, "€760.00 spent on the line");
  expect(percentIn(await ok(rig, g.marc, "getBudgetLine", { params: { lineId: b.line.l! }, query: { period: "2026-11" } })), "control: 24% left at the first read").toBe(24);

  const more = seedMovement(rig, 52, { entityId: g.aurore, date: "2026-11-16", direction: "out", cents: 5000, counterparty: "Delvaux Transport" });
  await ok(rig, g.marc, "mapToBudgetLine", { body: { items: [{ subjectType: "movement", subjectId: more }], lineId: b.line.l } }, "€50.00 more spent");
  const pb = await ok<{ id: string }>(rig, ines, "createPayBack", { body: { kind: "purchase", values: { merchant: "Fnac", amount: { cents: 3000, currency: "EUR" }, purchaseDate: "2026-11-12", note: null, budgetLineId: b.line.l }, receipts: [fileOf("tms-pb-3000")] } }, "Inès's item on the line");
  await ok(rig, ines, "submitPayBack", { params: { payBackId: pb.id } }, "Inès submits it");
  const snapshot = rig.sql(`SELECT budget_snapshot::text FROM approval_flow WHERE subject_id = ${lit(pb.id)}`)[0]?.[0];
  expect(snapshot, "the flow holds its budget snapshot").toBeTruthy();
  expect(percentIn(JSON.parse(snapshot!)), "the engine decided on 19% left").toBe(19);
});
