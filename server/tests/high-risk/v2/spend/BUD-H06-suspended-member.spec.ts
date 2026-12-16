/**
 * Protects docs/spec/budgets.md section 9, row 6 "A suspended member is still paid back":
 * "Lina is suspended on `lim_aurfuel`; her €12.00 pay-back must be refused while Camille's €12.00 on the same limit is
 * accepted."
 *
 * Fails first on: the stub (getLimit answers 501).
 * Fails on the built service if: Lina's request is accepted, or a pay-back of hers exists on the limit.
 * Positive control: Camille's €12.00 on the same limit is accepted.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { money, readValues } from "../../rig.js";
import { call, countOf, fileOf, gate, group, lit, ok, person, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import { makeLimit } from "./budgets.js";
import type { Rig } from "./kit.js";

const GATE = gate(["createLimit", "createPayBack", "getLimit", "getPayBack", "suspendMember"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("budh06", { fixtures: { "tms-fuel-12": readValues({ supplier: "Total Energies", total: money(1200), date: "2026-11-12" }) } });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-047 BUD 6: Lina, suspended on the fuel limit, is refused €12.00 while Camille is accepted", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const lina = await person(rig, g.marc, "Lina Vermeulen", "member", [g.aurore]);
  await requireServed(rig, g.marc, ["getLimit", "getPayBack"]);
  const fuel = await makeLimit(rig, g.marc, { name: "Aurore fuel", entityId: g.aurore, cents: 20000, memberIds: [lina.personId, g.camille.personId], ownerId: g.marc.personId });
  await ok(rig, g.marc, "suspendMember", { params: { limitId: fuel, personId: lina.personId }, body: {} }, "Marc suspends Lina on the limit");
  const body = { kind: "purchase", values: { merchant: "Total Energies", amount: { cents: 1200, currency: "EUR" }, purchaseDate: "2026-11-12", note: null, spendLimitId: fuel }, receipts: [fileOf("tms-fuel-12")] };

  const refused = await call(rig, lina, "createPayBack", { body });
  const code = (refused.body as { error?: { code?: string } } | null)?.error?.code;
  expect(`${refused.status} ${code}`, `Lina's request is refused (${refused.text.slice(0, 200)})`).toMatch(/^(409 conflict|403 not_allowed)$/);
  expect(countOf(rig, `SELECT count(*) FROM pay_back WHERE spend_limit_id = ${lit(fuel)} AND payee_person_id = ${lit(lina.personId)}`), "no pay-back of Lina on the limit").toBe(0);
  await ok(rig, g.camille, "createPayBack", { body }, "control: Camille's €12.00 on the same limit");
});
