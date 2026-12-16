/**
 * Protects docs/spec/budgets.md section 9, row 16 "A wrong currency hides an overrun":
 * "A €200.00 plan and a £100.00 pay-back dated 10 Nov 2026 must count at the ECB rate of 10 Nov 2026, never as
 * €100.00." (docs/DIGEST-V2.md "Money rule": the item's own date, one half-up rounding.)
 *
 * The ECB rate of 10 Nov 2026 is written as multi-entity.md's `fx_rate`: 0.865000 GBP per euro, so £100.00 is
 * €115.61 (100 / 0.865 = 115.6069…). A second rate on 11 Nov (0.900000) catches a wrong date.
 * Fails first on: the stub (getBudgetLine answers 501).
 * Fails on the built service if: the line's November actual is not €115.61 (€100.00 is the hidden-overrun answer;
 * €111.11 is the 11 Nov rate).
 * Positive control: the line plans €200.00.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { gate, group, insert, ok, payBackRow, person, requireServed, RIG_TIMEOUT_MS, row, startSpendRig, TEST_TIMEOUT_MS, tid } from "./kit.js";
import { makeBudget } from "./budgets.js";
import type { Rig } from "./kit.js";

const GATE = gate(["activateBudget", "createBudgetDraft", "editBudgetLines", "getBudgetLine", "listBudgetLines", "mapToBudgetLine"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("budh16");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-057 BUD 16: a £100.00 pay-back of 10 Nov counts €115.61 against a €200.00 plan, never €100.00", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const ines = await person(rig, g.marc, "Inès Dubois", "member", [g.aurore]);
  const rates = [
    row("fx_rate", { id: tid("fxr", 1), currency: "GBP", rateDate: "2026-11-10", perEuro: { micros: 865000, currency: "GBP", per: "euro" }, source: "ecb", readAt: "2026-11-10T16:00:00+01:00" }),
    row("fx_rate", { id: tid("fxr", 2), currency: "GBP", rateDate: "2026-11-11", perEuro: { micros: 900000, currency: "GBP", per: "euro" }, source: "ecb", readAt: "2026-11-11T16:00:00+01:00" }),
  ];
  await requireServed(rig, g.marc, ["getBudgetLine", "listBudgetLines"]);
  insert(rig, ...rates);
  const b = await makeBudget(rig, g.marc, [{ key: "l", path: ["Centre Aurore", "6250 Travel"], novemberCents: 20000 }]);
  insert(rig, payBackRow(41, g.org, ines.personId, 10000, { merchant: "London taxi", amount: { cents: 10000, currency: "GBP" }, payoutAmount: null, purchaseDate: "2026-11-10", state: "approved", approvedAt: "2026-11-12T10:00:00+01:00", budgetLineId: b.line.l }));
  await ok(rig, g.marc, "mapToBudgetLine", { body: { items: [{ subjectType: "pay_back", subjectId: tid("pb", 41) }], lineId: b.line.l } }, "the pay-back counts on the line");

  const line = await ok<{ plan?: { cents?: number }; actual?: { cents?: number; currency?: string } }>(rig, g.marc, "getBudgetLine", { params: { lineId: b.line.l! }, query: { period: "2026-11" } });
  expect(line.plan?.cents, "control: the line plans €200.00").toBe(20000);
  expect(line.actual?.currency, "the actual is in euro").toBe("EUR");
  expect(line.actual?.cents, "£100.00 at the 10 Nov rate is €115.61").toBe(11561);
});
