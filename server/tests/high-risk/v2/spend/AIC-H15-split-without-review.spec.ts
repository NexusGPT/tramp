/**
 * Protects docs/spec/ai-cost.md section 9, row 15 "A coding split booked without review":
 * "Accepting nothing leaves the split rows in state `to_review`, never `ready`."
 *
 * October's Anthropic charge (€312.40 at the rate of 30 Oct) is matched by the jobs to the Anthropic payment; Marc
 * confirms the match with `acceptSplit: false` (`decideAiCharge`: "confirm, movementId, acceptGap with reason,
 * acceptSplit").
 * Fails first on: the stub (listAiCharges answers 501).
 * Fails on the built service if: any coding of the Anthropic payment is `ready` (or synced) after the decision.
 * Positive control: the decision is accepted (200).
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { countOf, gate, group, insert, lit, ok, requireServed, RIG_TIMEOUT_MS, row, runAreaJobs, seedMovement, startSpendRig, TEST_TIMEOUT_MS, tid } from "./kit.js";
import { connectAnthropic } from "./aicost.js";
import type { Rig } from "./kit.js";

const GATE = gate(["decideAiCharge", "listAiCharges", "v2-ai-cost", "v2-security-roles"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("aich15");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-072 AIC 15: confirming a charge while accepting no split leaves its codings to review", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const rate = row("fx_rate", { id: tid("fxr", 31), currency: "USD", rateDate: "2026-10-30", perEuro: { micros: 1082266, currency: "USD", per: "euro" }, source: "ecb", readAt: "2026-10-30T16:00:00+01:00" });
  await requireServed(rig, g.marc, ["listAiCharges", "decideAiCharge"]);
  insert(rig, rate);
  const con = await connectAnthropic(rig, g.marc);
  insert(rig, row("ai_usage", { id: tid("aiu", 41), organisationId: g.org, connectionId: con, usageDate: "2026-10-30", aiKeyId: null, providerUserEmail: null, personId: g.camille.personId, entityId: g.aurore, departmentId: null, model: "claude-sonnet", product: "api", configuration: null, inputTokens: 9000000, cachedInputTokens: 0, outputTokens: 900000, webSearchRequests: 0, cost: { cents: 33810, currency: "USD" }, costSource: "provider", costReporting: null, fxRateId: null, source: "import", importRunId: null, devTokenId: null }));
  const anthropic = seedMovement(rig, 71, { entityId: g.aurore, date: "2026-11-03", direction: "out", cents: 31240, counterparty: "ANTHROPIC, PBC" });

  await runAreaJobs(rig, "ai-cost", "2026-11-17");
  const charge = (await ok<{ items: Array<{ id: string }> }>(rig, g.marc, "listAiCharges", { query: { month: "2026-10" } })).items[0];
  expect(charge, "October's charge row exists").toBeDefined();
  await ok(rig, g.marc, "decideAiCharge", { params: { reconciliationId: charge!.id }, body: { confirm: true, movementId: anthropic, acceptGap: null, acceptSplit: false } }, "control: Marc confirms the match, accepting no split");
  expect(countOf(rig, `SELECT count(*) FROM coding WHERE subject_type = 'movement' AND subject_id = ${lit(anthropic)} AND state IN ('ready', 'synced')`), "codings of the payment marked ready").toBe(0);
});
