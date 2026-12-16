/**
 * Protects docs/spec/budgets.md section 9, row 11 "A formula in the budget template runs on the finance lead's
 * computer":
 * "A line value `=HYPERLINK("http://x")` in the chart must appear in the downloaded CSV as `'=HYPERLINK("http://x")`."
 * (docs/DIGEST-V2.md "Escaping rule": V2.csvCell.)
 *
 * Fails first on: the stub (downloadBudgetTemplate answers 501).
 * Fails on the built service if: the CSV holds a cell that starts with `=HYPERLINK`, or lacks the escaped text.
 * Positive control: the CSV holds the plain line "6130 Transport".
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { call, expectStatus, gate, group, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import { makeBudget } from "./budgets.js";
import type { Rig } from "./kit.js";

const GATE = gate(["activateBudget", "createBudgetDraft", "downloadBudgetTemplate", "editBudgetLines", "listBudgetLines"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("budh11");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-052 BUD 11: a formula line in the budget comes out of the template CSV as inert text", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  await requireServed(rig, g.marc, ["downloadBudgetTemplate", "listBudgetLines"]);
  const b = await makeBudget(rig, g.marc, [
    { key: "plain", path: ["Centre Aurore", "6130 Transport"], novemberCents: 100000 },
    { key: "formula", path: ["Centre Aurore", '=HYPERLINK("http://x")'], novemberCents: 100 },
  ]);
  const a = await call(rig, g.marc, "downloadBudgetTemplate", { params: { budgetId: b.budgetId } });
  expectStatus(a, 200, "Marc downloads the template");
  let csv = a.text;
  const b64 = (a.body as { contentBase64?: string } | null)?.contentBase64;
  if (b64) csv = Buffer.from(b64, "base64").toString("utf8");
  expect(csv.includes("6130 Transport"), "control: the CSV holds the plain line").toBe(true);
  expect(csv.includes(`'=HYPERLINK(""http://x"")`) || csv.includes(`'=HYPERLINK("http://x")`), "the formula is written with a leading apostrophe").toBe(true);
  const cells = csv.split(/\r?\n/).flatMap((l) => l.split(",")).map((c) => c.replace(/^"/, ""));
  expect(cells.filter((c) => c.startsWith("=")), "cells that start with =").toEqual([]);
});
