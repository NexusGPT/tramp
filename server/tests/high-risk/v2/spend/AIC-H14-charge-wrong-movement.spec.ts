/**
 * Protects docs/spec/ai-cost.md section 9, row 14 "A provider charge marked matched with the wrong movement":
 * "Anthropic's October cost $338.10 is not matched to a €312.40 movement of supplier Lumiere Print."
 *
 * October's Anthropic usage ($338.10) is written as the import writes it; the dollar rate of 30 Oct 2026 makes it
 * €312.40 (1.082266 USD per euro: 338.10 / 1.082266 = 312.3995… → €312.40), the same euro amount as a Lumiere Print
 * payment of that week, the trap. An Anthropic card payment of the same amount is the right one. The AI cost jobs run.
 * Fails first on: the stub (listAiCharges answers 501).
 * Fails on the built service if: October's charge row points at the Lumiere Print movement.
 * Positive control: the charge row exists for October.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { gate, group, insert, ok, requireServed, RIG_TIMEOUT_MS, row, runAreaJobs, seedMovement, startSpendRig, TEST_TIMEOUT_MS, tid } from "./kit.js";
import { connectAnthropic } from "./aicost.js";
import type { Rig } from "./kit.js";

const GATE = gate(["listAiCharges", "v2-ai-cost", "v2-security-roles"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("aich14");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-071 AIC 14: Anthropic's $338.10 October charge is never matched to a €312.40 Lumiere Print payment", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const rate = row("fx_rate", { id: tid("fxr", 21), currency: "USD", rateDate: "2026-10-30", perEuro: { micros: 1082266, currency: "USD", per: "euro" }, source: "ecb", readAt: "2026-10-30T16:00:00+01:00" });
  await requireServed(rig, g.marc, ["listAiCharges"]);
  insert(rig, rate);
  const con = await connectAnthropic(rig, g.marc);
  insert(rig, row("ai_usage", { id: tid("aiu", 31), organisationId: g.org, connectionId: con, usageDate: "2026-10-30", aiKeyId: null, providerUserEmail: null, personId: null, entityId: null, departmentId: null, model: "claude-sonnet", product: "api", configuration: null, inputTokens: 9000000, cachedInputTokens: 0, outputTokens: 900000, webSearchRequests: 0, cost: { cents: 33810, currency: "USD" }, costSource: "provider", costReporting: null, fxRateId: null, source: "import", importRunId: null, devTokenId: null }));
  const lumiere = seedMovement(rig, 61, { entityId: g.aurore, date: "2026-11-02", direction: "out", cents: 31240, counterparty: "Lumiere Print" });
  const anthropic = seedMovement(rig, 62, { entityId: g.aurore, date: "2026-11-03", direction: "out", cents: 31240, counterparty: "ANTHROPIC, PBC" });

  await runAreaJobs(rig, "ai-cost", "2026-11-17");
  const rows = (await ok<{ items: Array<{ month?: string; movementId?: string | null }> }>(rig, g.marc, "listAiCharges", { query: { month: "2026-10" } }, "Marc opens October's charges")).items;
  expect(rows.length, "control: October's charge row exists").toBeGreaterThan(0);
  expect(rows.map((r) => r.movementId), "the charge points at the Lumiere Print payment").not.toContain(lumiere);
  expect(rows.map((r) => r.movementId).filter((m) => m !== null && m !== undefined && m !== anthropic), "the charge points at any payment but Anthropic's").toEqual([]);
});
