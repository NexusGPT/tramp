/**
 * Protects docs/spec/ai-cost.md section 9, row 6 "A wrong key is locked, which stops a customer's production work":
 * "`lockAiKey` on `aik_supbot01` sends exactly one lock call naming that key's `external_id` and none for another key."
 *
 * Two keys on one connection. What the test can read through the contract: the keys' states and the event log. The
 * provider call itself goes through the ai-providers adapter, which the contract gives no recording seam (handed back:
 * the adapter's lock calls need a sink like the mail sink).
 * Fails first on: the stub (lockAiKey answers 501).
 * Fails on the built service if: the other key is locked, the support bot's key is not, or more than one lock event
 * is written.
 * Positive control: the support bot's key is `locked` after the call.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { countOf, gate, group, lit, ok, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import { connectAnthropic, insertKey } from "./aicost.js";
import type { Rig } from "./kit.js";

const GATE = gate(["lockAiKey", "v2-security-roles"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("aich06");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-063 AIC 6: locking the support bot's key locks that key only, once", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  await requireServed(rig, g.marc, ["lockAiKey"]);
  const con = await connectAnthropic(rig, g.marc);
  const bot = insertKey(rig, 1, g.org, con, { name: "aurore-support-bot", entityId: g.aurore });
  const other = insertKey(rig, 2, g.org, con, { name: "aurore-reception-bot", entityId: g.aurore });
  const events = () => countOf(rig, `SELECT count(*) FROM event_log e WHERE row_to_json(e)::text LIKE ${lit(`%${bot}%`)}`);
  const before = events();

  await ok(rig, g.marc, "lockAiKey", { params: { aiKeyId: bot } }, "Marc locks the support bot's key");
  const state = (id: string) => rig.sql(`SELECT provider_state FROM ai_key WHERE id = ${lit(id)}`)[0]?.[0];
  expect(state(bot), "control: the support bot's key is locked").toBe("locked");
  expect(state(other), "the other key is untouched").toBe("active");
  expect(events() - before, "one lock event for the key").toBe(1);
});
