/**
 * Protects docs/spec/ai-cost.md section 9, row 10 "A client's or person's name leaves to the AI model":
 * "The briefing call of the AI port receives person ids and department names only; the recorded call holds no email
 * address."
 *
 * Camille's usage rows carry her provider email (`provider_user_email`), the field a briefing could leak. Every call of
 * the contract's ai port is recorded while the AI cost jobs run on the briefing day (Monday 16 Nov 2026).
 * Fails first on: the stub (listAiBriefings answers 501).
 * Fails on the built service if: a recorded AI call holds an email address or a person's name.
 * Positive control: the usage rows hold the email (there is something to leak).
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { countOf, EMAIL_PATTERN, gate, group, insert, lit, recordPort, requireServed, RIG_TIMEOUT_MS, row, runAreaJobs, startSpendRig, TEST_TIMEOUT_MS, tid } from "./kit.js";
import { connectAnthropic } from "./aicost.js";
import type { Rig } from "./kit.js";

const GATE = gate(["listAiBriefings", "v2-ai-cost", "v2-security-roles"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("aich10", { envExtra: { TRAMP_TODAY: "2026-11-16" } });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-067 AIC 10: the briefing sends the AI person ids and departments only, never an email", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  await requireServed(rig, g.marc, ["listAiBriefings"]);
  const con = await connectAnthropic(rig, g.marc);
  const day = (n: number, date: string, cents: number) =>
    row("ai_usage", { id: tid("aiu", n), organisationId: g.org, connectionId: con, usageDate: date, aiKeyId: null, providerUserEmail: g.camille.me.person.email, personId: g.camille.personId, entityId: g.aurore, departmentId: null, model: "claude-sonnet", product: "claude_code", configuration: null, inputTokens: 500000, cachedInputTokens: 0, outputTokens: 50000, webSearchRequests: 0, cost: { cents, currency: "EUR" }, costSource: "provider", costReporting: null, fxRateId: null, source: "import", importRunId: null, devTokenId: null });
  insert(rig, day(1, "2026-11-12", 610), day(2, "2026-11-13", 590), day(3, "2026-11-15", 4820));
  expect(countOf(rig, `SELECT count(*) FROM ai_usage WHERE provider_user_email = ${lit(g.camille.me.person.email)}`), "control: the usage holds Camille's email").toBe(3);

  const calls = recordPort("ai", "propose");
  await runAreaJobs(rig, "ai-cost", "2026-11-16");
  const sent = JSON.stringify(calls);
  expect(sent.match(EMAIL_PATTERN)?.[0] ?? null, "an email address in an AI call").toBeNull();
  expect(sent.includes(g.camille.me.person.name), "Camille's name in an AI call").toBe(false);
});
