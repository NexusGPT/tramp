/**
 * Protects docs/spec/ai-cost.md section 9, row 11 "Currency mixed up, so a limit is missed":
 * "A usage of $100.00 with an ECB rate of 0.9240 counts €92.40 against a €200 limit, not €100.00."
 *
 * 0.9240 euro per dollar is, in the contract's convention (docs/DIGEST-V2.md: units of the currency for 1 EUR),
 * 1.082251 USD per euro: 100 / 1.082251 = 92.39996… → €92.40 after one half-up rounding. A rate of the next day
 * (1.000000) catches a wrong date.
 * Fails first on: the stub (getAiPerson answers 501).
 * Fails on the built service if: Camille's November cost is not €92.40 (€100.00 is the mixed-up answer).
 * Positive control: her €200.00 limit is listed.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { gate, group, insert, ok, requireServed, RIG_TIMEOUT_MS, row, startSpendRig, TEST_TIMEOUT_MS, tid } from "./kit.js";
import { connectAnthropic } from "./aicost.js";
import type { Rig } from "./kit.js";

const GATE = gate(["getAiPerson", "listAiLimits", "setAiLimit", "v2-security-roles"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("aich11");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-068 AIC 11: $100.00 at the day's ECB rate counts €92.40 against Camille's €200.00 limit", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const rates = [
    row("fx_rate", { id: tid("fxr", 11), currency: "USD", rateDate: "2026-11-16", perEuro: { micros: 1082251, currency: "USD", per: "euro" }, source: "ecb", readAt: "2026-11-16T16:00:00+01:00" }),
    row("fx_rate", { id: tid("fxr", 12), currency: "USD", rateDate: "2026-11-17", perEuro: { micros: 1000000, currency: "USD", per: "euro" }, source: "ecb", readAt: "2026-11-17T16:00:00+01:00" }),
  ];
  await requireServed(rig, g.marc, ["getAiPerson", "listAiLimits"]);
  insert(rig, ...rates);
  const con = await connectAnthropic(rig, g.marc);
  insert(rig, row("ai_usage", { id: tid("aiu", 21), organisationId: g.org, connectionId: con, usageDate: "2026-11-16", aiKeyId: null, providerUserEmail: null, personId: g.camille.personId, entityId: g.aurore, departmentId: null, model: "claude-opus", product: "api", configuration: null, inputTokens: 2000000, cachedInputTokens: 0, outputTokens: 200000, webSearchRequests: 0, cost: { cents: 10000, currency: "USD" }, costSource: "provider", costReporting: null, fxRateId: null, source: "import", importRunId: null, devTokenId: null }));
  await ok(rig, g.marc, "setAiLimit", { body: { subjectType: "person", subjectId: g.camille.personId, kind: "soft", amount: { cents: 20000, currency: "EUR" }, period: "month", thresholds: [50, 90, 100], extraRecipients: [], excludedKeyIds: [] } }, "Camille's €200.00 limit");
  expect(JSON.stringify(await ok(rig, g.marc, "listAiLimits", { query: { subjectType: "person" } })).includes(g.camille.personId), "control: the limit is listed").toBe(true);

  const p = await ok<{ cost?: { cents?: number; currency?: string } }>(rig, g.marc, "getAiPerson", { params: { personId: g.camille.personId }, query: { from: "2026-11-01", to: "2026-11-30" } });
  expect(p.cost?.currency, "the cost is in euro").toBe("EUR");
  expect(p.cost?.cents, "$100.00 counts €92.40").toBe(9240);
});
