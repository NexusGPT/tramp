/**
 * Protects docs/spec/budgets.md section 9, row 1 "A budget owner reads another team's lines":
 * "Nora, owner of Aurore lines only, calls `GET /v1/budget-lines/bdl_lum6130` (a Lumen line) and must get `not_found`,
 * the same body as `bdl_doesnotexist`."
 *
 * Nora's own scope is the whole organisation here, so only her line ownership can keep the Lumen line from her.
 * Fails first on: the stub (getBudgetLine answers 501).
 * Fails on the built service if: Nora gets 200 or 403 for the Lumen line, or a body unlike a missing id's.
 * Positive controls: Nora reads her Aurore line; Marc reads the Lumen line.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { call, expectCode, gate, group, missingId, ok, person, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import { makeBudget } from "./budgets.js";
import type { Rig } from "./kit.js";

const GATE = gate(["activateBudget", "createBudgetDraft", "editBudgetLines", "getBudgetLine", "listBudgetLines", "setLineOwners"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("budh01");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-042 BUD 1: Nora, owner of Aurore lines only, gets not_found for a Lumen line", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const nora = await person(rig, g.marc, "Nora Willems", "member");
  await requireServed(rig, g.marc, ["getBudgetLine", "listBudgetLines"]);
  const b = await makeBudget(rig, g.marc, [
    { key: "aur", path: ["Centre Aurore", "6130 Transport"], novemberCents: 200000 },
    { key: "lum", path: ["Centre Lumen", "6130 Transport"], novemberCents: 150000 },
  ]);
  await ok(rig, g.marc, "setLineOwners", { params: { lineId: b.line.aur! }, body: { owners: [{ personId: nora.personId, access: "owner" }] } }, "Nora owns the Aurore line");

  await ok(rig, nora, "getBudgetLine", { params: { lineId: b.line.aur! }, query: { period: "2026-11" } }, "control: Nora reads her Aurore line");
  await ok(rig, g.marc, "getBudgetLine", { params: { lineId: b.line.lum! }, query: { period: "2026-11" } }, "control: Marc reads the Lumen line");
  const real = await call(rig, nora, "getBudgetLine", { params: { lineId: b.line.lum! }, query: { period: "2026-11" } });
  const missing = await call(rig, nora, "getBudgetLine", { params: { lineId: missingId("bdl") }, query: { period: "2026-11" } });
  expectCode(real, "not_found", "Nora asks for the Lumen line");
  expect(real.text.split(b.line.lum!).join("<id>"), "the answer equals a missing id's").toBe(missing.text.split(missingId("bdl")).join("<id>"));
});
