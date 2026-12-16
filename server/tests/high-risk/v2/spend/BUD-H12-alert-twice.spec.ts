/**
 * Protects docs/spec/budgets.md section 9, row 12 "An alert sent twice, or about a person to the wrong people":
 * "Running the alert job twice at 90% of `lim_aurfuel` must send one notice to Lina and one to Camille, and none to
 * Nora."
 *
 * Lina spends on the fuel limit (€180.00 of €200.00 = 90%) through a pay-back on it; Camille owns the limit; Nora is a
 * member of Aurore with no tie to it. The budgets jobs run twice on the same day. Notices are notifications.md records.
 * Fails first on: the stub (getLimit answers 501).
 * Fails on the built service if: Lina or Camille has more or less than one notice about the limit, or Nora has any.
 * Positive control: the first run gives Lina and Camille one notice each.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { countOf, gate, group, insert, lit, payBackRow, person, requireServed, RIG_TIMEOUT_MS, runAreaJobs, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import { makeLimit } from "./budgets.js";
import type { Rig } from "./kit.js";

const GATE = gate(["createLimit", "getLimit", "v2-budgets"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("budh12");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-053 BUD 12: two alert runs at 90% send one notice each to Lina and Camille, none to Nora", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const lina = await person(rig, g.marc, "Lina Vermeulen", "member", [g.aurore]);
  const nora = await person(rig, g.marc, "Nora Willems", "member", [g.aurore]);
  await requireServed(rig, g.marc, ["getLimit"]);
  const fuel = await makeLimit(rig, g.marc, { name: "Aurore fuel", entityId: g.aurore, cents: 20000, memberIds: [lina.personId], ownerId: g.camille.personId });
  insert(rig, payBackRow(31, g.org, lina.personId, 18000, { merchant: "Total Energies", state: "approved", approvedAt: "2026-11-10T10:00:00+01:00", spendLimitId: fuel, purchaseDate: "2026-11-09" }));
  const noticesOf = (p: string) => countOf(rig, `SELECT count(*) FROM notice WHERE recipient_person_id = ${lit(p)} AND (subject_id = ${lit(fuel)} OR facts::text LIKE ${lit(`%${fuel}%`)})`);

  await runAreaJobs(rig, "budgets", "2026-11-17");
  expect([noticesOf(lina.personId), noticesOf(g.camille.personId)], "control: the first run warns Lina and Camille once").toEqual([1, 1]);
  await runAreaJobs(rig, "budgets", "2026-11-17");
  expect([noticesOf(lina.personId), noticesOf(g.camille.personId), noticesOf(nora.personId)], "after two runs: Lina, Camille, Nora").toEqual([1, 1, 0]);
});
