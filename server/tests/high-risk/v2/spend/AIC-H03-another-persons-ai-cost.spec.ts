/**
 * Protects docs/spec/ai-cost.md section 9, row 3 "An employee sees another person's AI cost":
 * "Camille (member) calls `GET /v1/ai-cost/team/per_marc` and gets `not_found`."
 *
 * Fails first on: the stub (getAiPerson answers 501).
 * Fails on the built service if: Camille gets 200 or 403 for Marc, or a body unlike a missing id's.
 * Positive controls: Camille reads her own; Marc (finance lead) reads Camille's.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { call, expectCode, gate, group, missingId, ok, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import type { Rig } from "./kit.js";

const GATE = gate(["getAiPerson"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("aich03");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-060 AIC 3: Camille gets not_found for Marc's AI cost", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  await requireServed(rig, g.camille, ["getAiPerson"]);
  const q = { from: "2026-11-01", to: "2026-11-30" };
  await ok(rig, g.camille, "getAiPerson", { params: { personId: g.camille.personId }, query: q }, "control: Camille reads her own");
  await ok(rig, g.marc, "getAiPerson", { params: { personId: g.camille.personId }, query: q }, "control: Marc reads Camille's");
  const real = await call(rig, g.camille, "getAiPerson", { params: { personId: g.marc.personId }, query: q });
  const missing = await call(rig, g.camille, "getAiPerson", { params: { personId: missingId("per") }, query: q });
  expectCode(real, "not_found", "Camille asks for Marc's AI cost");
  expect(real.text.split(g.marc.personId).join("<id>"), "the answer equals a missing id's").toBe(missing.text.split(missingId("per")).join("<id>"));
});
