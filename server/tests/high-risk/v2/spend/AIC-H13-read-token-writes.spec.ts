/**
 * Protects docs/spec/ai-cost.md section 9, row 13 "A developer token writes with read scope":
 * "A token with `ai_cost:read` calls `PUT /v1/ai-cost/settings` and gets `not_allowed`."
 *
 * Marc makes a private developer app with the client-credentials grant and the scope `ai_cost:read`
 * (developer-platform.md `createDevApp`), and gets a token from `POST /v1/oauth/token` (`createToken`).
 * Fails first on: the stub (getAiCostAiSettings answers 501).
 * Fails on the built service if: the read token's PUT is accepted, or the settings change.
 * Positive control: the same token reads the settings (200).
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { expectCode, expectStatus, gate, group, ok, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import type { Rig } from "./kit.js";

const GATE = gate(["createDevApp", "createToken", "getAiCostAiSettings", "listDevApps", "putAiSettings"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("aich13");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-070 AIC 13: a token with ai_cost:read cannot change the AI cost settings", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  await requireServed(rig, g.marc, ["getAiCostAiSettings", "listDevApps"]);
  const app = await ok<{ clientId?: string; clientSecret?: string; client_id?: string; client_secret?: string }>(rig, g.marc, "createDevApp", { body: { name: "Cost reader", reach: "organisation", grantTypes: ["client_credentials"], scopes: ["ai_cost:read"], redirectUris: [], termsAccepted: true } }, "Marc makes a read-only app");
  const tok = await rig.call("POST", "/v1/oauth/token", { body: { grant_type: "client_credentials", client_id: app.clientId ?? app.client_id, client_secret: app.clientSecret ?? app.client_secret, scope: "ai_cost:read" } });
  expectStatus(tok, 201, "the app gets a token");
  const reader = { token: (tok.body as { access_token: string }).access_token, personId: g.marc.personId, me: g.marc.me };

  const before = await rig.call("GET", "/v1/ai-cost/settings", { token: reader.token });
  expectStatus(before, 200, "control: the read token reads the settings");
  const version = (before.body as { version?: number }).version ?? 1;
  expectCode(await rig.call("PUT", "/v1/ai-cost/settings", { token: reader.token, body: { version, briefingDay: "friday" } }), "not_allowed", "the read token writes the settings");
  const after = await rig.call("GET", "/v1/ai-cost/settings", { token: reader.token });
  expect(after.text, "the settings are unchanged").toBe(before.text);
});
