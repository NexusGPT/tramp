/**
 * Protects docs/spec/budgets.md section 9, row 5 "Money paid back on a limit that should take nothing (money lost)":
 * "A €40.00 pay-back request on the terminated limit `lim_aurfuel` must be refused with `conflict` and create no
 * payment order."
 *
 * Fails first on: the stub (getLimit answers 501).
 * Fails on the built service if: the request on the terminated limit is accepted, or a pay-back or payment order is
 * made for it.
 * Positive control: the same €40.00 request on a live Aurore limit is accepted.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { money, readValues } from "../../rig.js";
import { call, countOf, expectCode, fileOf, gate, group, lit, ok, person, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import { makeLimit } from "./budgets.js";
import type { Rig } from "./kit.js";

const GATE = gate(["createLimit", "createPayBack", "getLimit", "getPayBack", "terminateLimit"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("budh05", { fixtures: { "tms-fuel-40": readValues({ supplier: "Total Energies", total: money(4000), date: "2026-11-12" }) } });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-046 BUD 5: a €40.00 pay-back on a terminated limit is refused with conflict and pays nothing", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const lina = await person(rig, g.marc, "Lina Vermeulen", "member", [g.aurore]);
  await requireServed(rig, g.marc, ["getLimit", "getPayBack"]);
  const fuel = await makeLimit(rig, g.marc, { name: "Aurore fuel", entityId: g.aurore, cents: 20000, memberIds: [lina.personId], ownerId: g.camille.personId });
  const live = await makeLimit(rig, g.marc, { name: "Aurore fuel 2", entityId: g.aurore, cents: 20000, memberIds: [lina.personId], ownerId: g.camille.personId });
  await ok(rig, g.marc, "terminateLimit", { params: { limitId: fuel }, body: {} }, "Marc terminates the fuel limit");
  const body = (limitId: string) => ({ kind: "purchase", values: { merchant: "Total Energies", amount: { cents: 4000, currency: "EUR" }, purchaseDate: "2026-11-12", note: null, spendLimitId: limitId }, receipts: [fileOf("tms-fuel-40")] });
  const orders = countOf(rig, "SELECT count(*) FROM payment_order");

  expectCode(await call(rig, lina, "createPayBack", { body: body(fuel) }), "conflict", "Lina asks €40.00 on the terminated limit");
  expect(countOf(rig, `SELECT count(*) FROM pay_back WHERE spend_limit_id = ${lit(fuel)}`), "no pay-back on the terminated limit").toBe(0);
  expect(countOf(rig, "SELECT count(*) FROM payment_order"), "no payment order").toBe(orders);
  await ok(rig, lina, "createPayBack", { body: body(live) }, "control: the same request on a live limit");
});
