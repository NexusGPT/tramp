/**
 * Protects docs/spec/ai-cost.md section 9, row 12 "A spike answered by someone else":
 * "Marc calls `POST /v1/ai-cost/spikes/aisp_cam1116/answer` and gets `not_found`."
 *
 * Camille's spike of 16 Nov is an `ai_spike` row (ai-cost.md 5.8; no contract schema yet, written to its store).
 * Fails first on: the stub (getAiSpike answers 501).
 * Fails on the built service if: Marc's answer is accepted (even as finance lead), or the spike changes.
 * Positive control: Camille answers her own spike (200, state `answered`).
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { call, expectCode, gate, group, insertStore, lit, ok, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS, tid } from "./kit.js";
import type { Rig } from "./kit.js";

const GATE = gate(["answerAiSpike", "getAiSpike"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("aich12");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-069 AIC 12: Marc gets not_found when he answers Camille's spike", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  await requireServed(rig, g.marc, ["getAiSpike", "answerAiSpike"]);
  const spike = tid("aisp", 1);
  insertStore(rig, "ai_spike", { id: spike, organisation_id: g.org, person_id: g.camille.personId, spike_date: "2026-11-16", day_cost_cents: 4820, day_cost_currency: "EUR", baseline_cents: 610, baseline_currency: "EUR", peer_baseline_cents: null, peer_baseline_currency: null, times_usual: 7.9, driver_type: "model", driver_ref: "claude-opus", answer: null, note: null, answered_at: null, state: "waiting" });

  expectCode(await call(rig, g.marc, "answerAiSpike", { params: { spikeId: spike }, body: { answer: "intended", note: "Fine" } }), "not_found", "Marc answers Camille's spike");
  expect(rig.sql(`SELECT state, answer FROM ai_spike WHERE id = ${lit(spike)}`)[0], "the spike is unchanged").toEqual(["waiting", ""]);
  await ok(rig, g.camille, "answerAiSpike", { params: { spikeId: spike }, body: { answer: "intended", note: "Migration of prompts" } }, "control: Camille answers her own spike");
  expect(rig.sql(`SELECT state FROM ai_spike WHERE id = ${lit(spike)}`)[0]?.[0], "control: the spike is answered").toBe("answered");
});
