/**
 * Protects docs/spec/ai-cost.md section 9, row 5 "Another organisation's data":
 * "A person of a second organisation calls `GET /v1/ai-cost/keys/aik_supbot01` and gets `not_found`."
 *
 * The route table has no `GET /v1/ai-cost/keys/{aiKeyId}` (ai-cost.md section 6 lists PATCH, lock and unlock only;
 * handed back as a spec conflict). The test asks by the key's own path with the requests that exist: a PATCH that
 * changes nothing, and the lock.
 * Fails first on: the stub (updateAiKey answers 501).
 * Fails on the built service if: either answers anything but not_found to the other organisation, or the key changes.
 * Positive control: Marc's empty PATCH on the key answers 200.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { call, expectCode, gate, group, lit, ok, otherOrganisation, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import { connectAnthropic, insertKey } from "./aicost.js";
import type { Rig } from "./kit.js";

const GATE = gate(["lockAiKey", "updateAiKey", "v2-security-roles"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("aich05");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-062 AIC 5: a person of another organisation gets not_found for the support bot's key", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const other = await otherOrganisation(rig, "aich05");
  await requireServed(rig, g.marc, ["updateAiKey", "lockAiKey"]);
  const con = await connectAnthropic(rig, g.marc);
  const key = insertKey(rig, 1, g.org, con, { name: "aurore-support-bot", entityId: g.aurore });

  await ok(rig, g.marc, "updateAiKey", { params: { aiKeyId: key }, body: {} }, "control: Marc's empty PATCH on the key");
  expectCode(await call(rig, other, "updateAiKey", { params: { aiKeyId: key }, body: {} }), "not_found", "the other organisation's PATCH");
  expectCode(await call(rig, other, "lockAiKey", { params: { aiKeyId: key } }), "not_found", "the other organisation's lock");
  expect(rig.sql(`SELECT provider_state FROM ai_key WHERE id = ${lit(key)}`)[0]?.[0], "the key is unchanged").toBe("active");
});
