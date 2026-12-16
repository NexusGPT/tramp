/**
 * Protects docs/spec/ai-cost.md section 9, row 4 "A member of Aurore sees Lumen's keys":
 * "A member scoped to Aurore lists keys and gets none whose `entity_id` is `ent_lumen`."
 *
 * One key of Aurore, one of Lumen, on one Anthropic connection. The member is an accountant-like reader limited to
 * Aurore: a member of Aurore (ai-cost.md section 6 gives members `read_own_ai_cost`; a list they may not read at all
 * answers not_allowed, which also keeps Lumen's key from them).
 * Fails first on: the stub (listAiKeys answers 501).
 * Fails on the built service if: the member's answer names the Lumen key.
 * Positive control: Marc's list holds both keys.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { call, gate, group, ok, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import { connectAnthropic, insertKey } from "./aicost.js";
import type { Rig } from "./kit.js";

const GATE = gate(["listAiKeys", "v2-security-roles"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("aich04");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-061 AIC 4: a member of Aurore never gets a Lumen key in the key list", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  await requireServed(rig, g.marc, ["listAiKeys"]);
  const con = await connectAnthropic(rig, g.marc);
  const aur = insertKey(rig, 1, g.org, con, { name: "aurore-support-bot", entityId: g.aurore });
  const lum = insertKey(rig, 2, g.org, con, { name: "lumen-reception-bot", entityId: g.lumen });

  const marcs = JSON.stringify(await ok(rig, g.marc, "listAiKeys", {}, "control: Marc lists the keys"));
  expect([marcs.includes(aur), marcs.includes(lum)], "control: Marc sees both keys").toEqual([true, true]);
  const camille = await call(rig, g.camille, "listAiKeys");
  expect([200, 403].includes(camille.status), `Camille's list answers (${camille.status} ${camille.text.slice(0, 200)})`).toBe(true);
  for (const leak of [lum, "lumen-reception-bot", g.lumen]) expect(camille.text.includes(leak), `Camille's answer holds ${leak}`).toBe(false);
});
