/**
 * Protects docs/spec/budgets.md section 9, row 2 "The group view leaks entities outside a person's scope":
 * "Camille (member, Aurore only) calls `GET /v1/budgets/bud_2026ops/group` and must see one row, Aurore, never Lumen or
 * Cobalt amounts."
 *
 * The plans are chosen so each centre's amount is unique text (Aurore €2,000.00, Lumen €1,513.37, Cobalt €1,707.29).
 * Fails first on: the stub (getBudgetGroup answers 501).
 * Fails on the built service if: Camille's answer names Lumen or Cobalt, or holds their plan amounts.
 * Positive control: Marc's group view names all three centres; Camille's names Aurore.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { gate, group, ok, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import { makeBudget } from "./budgets.js";
import type { Rig } from "./kit.js";

const GATE = gate(["activateBudget", "createBudgetDraft", "editBudgetLines", "getBudgetGroup", "listBudgetLines"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("budh02");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-043 BUD 2: Camille's group view holds Aurore only, never Lumen or Cobalt amounts", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  await requireServed(rig, g.marc, ["getBudgetGroup", "listBudgetLines"]);
  const b = await makeBudget(rig, g.marc, [
    { key: "aur", path: ["Centre Aurore", "6130 Transport"], novemberCents: 200000 },
    { key: "lum", path: ["Centre Lumen", "6130 Transport"], novemberCents: 151337 },
    { key: "cob", path: ["Centre Cobalt", "6130 Transport"], novemberCents: 170729 },
  ]);
  const marcs = JSON.stringify(await ok(rig, g.marc, "getBudgetGroup", { params: { budgetId: b.budgetId }, query: { period: "2026-11" } }, "control: Marc's group view"));
  for (const id of [g.aurore, g.lumen, g.cobalt]) expect(marcs.includes(id), `control: Marc sees ${id}`).toBe(true);

  const camilles = JSON.stringify(await ok(rig, g.camille, "getBudgetGroup", { params: { budgetId: b.budgetId }, query: { period: "2026-11" } }, "Camille's group view"));
  expect(camilles.includes(g.aurore), "control: Camille sees Aurore").toBe(true);
  for (const leak of [g.lumen, g.cobalt, "Centre Lumen", "Centre Cobalt", "151337", "170729", "1513.37", "1707.29"]) {
    expect(camilles.includes(leak), `Camille's view holds ${leak}`).toBe(false);
  }
});
