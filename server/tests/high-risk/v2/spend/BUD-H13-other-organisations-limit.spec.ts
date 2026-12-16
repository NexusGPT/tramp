/**
 * Protects docs/spec/budgets.md section 9, row 13 "Another organisation's limit by id":
 * "A finance lead of a second organisation calling `GET /v1/limits/lim_aurfuel` must get `not_found`."
 *
 * Fails first on: the stub (getLimit answers 501).
 * Fails on the built service if: the other organisation's finance lead gets 200 or 403, or a body unlike a missing id's.
 * Positive control: Marc reads the limit.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { call, expectCode, gate, group, missingId, ok, otherOrganisation, person, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import { makeLimit } from "./budgets.js";
import type { Rig } from "./kit.js";

const GATE = gate(["createLimit", "getLimit"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("budh13");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-054 BUD 13: a finance lead of another organisation gets not_found for Aurore's fuel limit", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const lina = await person(rig, g.marc, "Lina Vermeulen", "member", [g.aurore]);
  const other = await otherOrganisation(rig, "budh13");
  await requireServed(rig, g.marc, ["getLimit"]);
  const fuel = await makeLimit(rig, g.marc, { name: "Aurore fuel", entityId: g.aurore, cents: 20000, memberIds: [lina.personId], ownerId: g.camille.personId });

  await ok(rig, g.marc, "getLimit", { params: { limitId: fuel } }, "control: Marc reads the limit");
  const real = await call(rig, other, "getLimit", { params: { limitId: fuel } });
  const missing = await call(rig, other, "getLimit", { params: { limitId: missingId("lim") } });
  expectCode(real, "not_found", "the other organisation asks for the limit");
  expect(real.text.split(fuel).join("<id>"), "the answer equals a missing id's").toBe(missing.text.split(missingId("lim")).join("<id>"));
});
