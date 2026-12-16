/**
 * Protects docs/spec/ai-cost.md section 9, row 7 "Auto-lock fires when it is off":
 * "A key at €410 of a €400 limit with `auto_lock = false` sends no lock call after the import."
 *
 * The key's November usage (€410.00) is written as the import writes it (`ai_usage`, contract record); the key's limit
 * is €400.00 (`setAiLimit`); then the AI cost jobs run (the after-import checks).
 * Fails first on: the stub (setAiLimit's key reads answer 501).
 * Fails on the built service if: the key is locked.
 * Positive control: a second key with auto-lock ON and the same usage and limit is locked by the same run.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { gate, group, insert, lit, ok, requireServed, RIG_TIMEOUT_MS, row, runAreaJobs, startSpendRig, TEST_TIMEOUT_MS, tid } from "./kit.js";
import { connectAnthropic, insertKey } from "./aicost.js";
import type { Rig } from "./kit.js";

const GATE = gate(["listAiLimits", "setAiLimit", "updateAiKey", "v2-ai-cost", "v2-security-roles"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("aich07");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-064 AIC 7: a key over its limit with auto-lock off is not locked after the import", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  await requireServed(rig, g.marc, ["listAiLimits", "updateAiKey"]);
  const con = await connectAnthropic(rig, g.marc);
  const off = insertKey(rig, 1, g.org, con, { name: "bot-auto-lock-off", entityId: g.aurore, autoLock: false });
  const on = insertKey(rig, 2, g.org, con, { name: "bot-auto-lock-on", entityId: g.aurore, autoLock: true });
  const usage = (n: number, key: string) =>
    row("ai_usage", { id: tid("aiu", n), organisationId: g.org, connectionId: con, usageDate: "2026-11-16", aiKeyId: key, providerUserEmail: null, personId: null, entityId: g.aurore, departmentId: null, model: "claude-sonnet", product: "api", configuration: null, inputTokens: 1000000, cachedInputTokens: 0, outputTokens: 100000, webSearchRequests: 0, cost: { cents: 41000, currency: "EUR" }, costSource: "provider", costReporting: null, fxRateId: null, source: "import", importRunId: null, devTokenId: null });
  insert(rig, usage(1, off), usage(2, on));
  for (const key of [off, on]) await ok(rig, g.marc, "setAiLimit", { body: { subjectType: "key", subjectId: key, kind: "hard", amount: { cents: 40000, currency: "EUR" }, period: "month", thresholds: [50, 90, 100], extraRecipients: [], excludedKeyIds: [] } }, `a €400.00 limit on ${key}`);

  await runAreaJobs(rig, "ai-cost", "2026-11-17");
  const state = (id: string) => rig.sql(`SELECT provider_state FROM ai_key WHERE id = ${lit(id)}`)[0]?.[0];
  expect(state(on), "control: with auto-lock on, the same run locks the key").toBe("locked");
  expect(state(off), "with auto-lock off, the key stays active").toBe("active");
});
