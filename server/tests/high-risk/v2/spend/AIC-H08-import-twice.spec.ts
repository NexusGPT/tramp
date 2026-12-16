/**
 * Protects docs/spec/ai-cost.md section 9, row 8 "An import counted twice inflates cost and fires false alerts":
 * "Running the 17 Nov Anthropic import twice leaves Camille's November at €139.70, not €187.90, and sends no second 50%
 * notice."
 *
 * The import reads the provider through the ai-providers adapter, which answers from its recorded Anthropic answer in
 * tests (ai-cost.md section 11: "recorded answers in tests only"); the figures are the area's demo (section 10).
 * Camille has a €250.00 monthly limit with a 50% threshold.
 * Fails first on: the stub (runAiImport answers 501).
 * Fails on the built service if: Camille's November total after two runs differs from after one run, or she has two
 * 50% notices.
 * Positive control: after the first run her November total is €139.70 and she has one 50% notice.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { countOf, gate, group, lit, ok, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import { connectAnthropic } from "./aicost.js";
import type { Rig } from "./kit.js";

const GATE = gate(["getAiPerson", "listAiLimits", "runAiImport", "setAiLimit", "v2-security-roles"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("aich08");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

const novemberCents = (x: unknown) => (x as { cost?: { cents?: number }; total?: { cents?: number } }).cost?.cents ?? (x as { total?: { cents?: number } }).total?.cents;

GATE.it("TESTS-MONEY-SPEND-065 AIC 8: running the 17 Nov import twice keeps Camille at €139.70 with one 50% notice", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  await requireServed(rig, g.marc, ["getAiPerson", "listAiLimits"]);
  const con = await connectAnthropic(rig, g.marc);
  await ok(rig, g.marc, "setAiLimit", { body: { subjectType: "person", subjectId: g.camille.personId, kind: "soft", amount: { cents: 25000, currency: "EUR" }, period: "month", thresholds: [50, 90, 100], extraRecipients: [], excludedKeyIds: [] } }, "Camille's €250.00 limit");
  const fiftyNotices = () => countOf(rig, `SELECT count(*) FROM notice WHERE recipient_person_id = ${lit(g.camille.personId)} AND subject_type = 'ai_limit_alert' AND facts::text LIKE '%50%'`);
  const read = async () => novemberCents(await ok(rig, g.marc, "getAiPerson", { params: { personId: g.camille.personId }, query: { from: "2026-11-01", to: "2026-11-30" } }));

  await ok(rig, g.marc, "runAiImport", { body: { connectionId: con, from: "2026-11-17", to: "2026-11-17" } }, "the 17 Nov import");
  expect(await read(), "control: Camille's November after one run").toBe(13970);
  expect(fiftyNotices(), "control: one 50% notice").toBe(1);

  await ok(rig, g.marc, "runAiImport", { body: { connectionId: con, from: "2026-11-17", to: "2026-11-17" } }, "the same import again");
  expect(await read(), "Camille's November after two runs").toBe(13970);
  expect(fiftyNotices(), "no second 50% notice").toBe(1);
});
