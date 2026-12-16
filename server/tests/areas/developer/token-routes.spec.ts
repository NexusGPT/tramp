import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { insertToken } from "../../../src/areas/developer/adapters/dev-token-store.js";
import { newV2Id } from "../../../src/areas/developer/domain/basics.js";
import { newTokenValue, sha256 } from "../../../src/areas/developer/domain/secrets.js";
import { expectStatus, MARC, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS } from "../../high-risk/rig.js";
import type { Answer, SignedIn } from "../../high-risk/rig.js";
import { seedApp, startDevRig } from "./setup.js";
import type { DevRig } from "./setup.js";

/**
 * Developer tokens on live routes, through the core's token seam (registerTokenAuthenticator): the token's own check
 * (scope, read-only) runs BEFORE the role and scope checks. Every case here was seen red under a planted break first
 * (_captures/svc-developer/mutation3.log).
 */
let t: DevRig;
let marc: SignedIn;
beforeAll(async () => {
  t = await startDevRig("tokenroutes");
  marc = await t.rig.signIn(MARC);
}, RIG_TIMEOUT_MS);
afterAll(async () => t?.close(), RIG_TIMEOUT_MS);

const code = (a: Answer) => [a.status, (a.body as { error?: { code?: string } } | null)?.error?.code];

/** A client-credentials token of an app made by Marc (finance lead) with these scopes. */
async function tokenOf(scopes: string[]): Promise<{ token: string; appId: string; clientId: string; secret: string }> {
  const { app, secret } = await seedApp(t.db, { org: t.ids.org, maker: t.ids.marc, grantTypes: ["client_credentials"], scopes });
  const res = await t.rig.call("POST", "/v1/oauth/token", { body: { grant_type: "client_credentials", client_id: app.clientId, client_secret: secret } });
  expectStatus(res, 201, "createToken");
  return { token: (res.body as { access_token: string }).access_token, appId: app.id, clientId: app.clientId, secret };
}

describe("developer tokens on live routes (DEV-07, DEV-11, DEV-17, DEV-27, DEV-29)", () => {
  it("DEV-17 a token reaches a route of its scope and is refused one outside it, and every route with no scope mark", async () => {
    const { token } = await tokenOf(["custom_records:read", "webhooks:read"]);
    expectStatus(await t.rig.call("GET", "/v1/custom-records/tables", { token }), 200, "listCustomTables with custom_records:read");
    expect(code(await t.rig.call("POST", "/v1/custom-records/tables", { token, body: { kind: "custom", apiName: "nope", label: "No" } }))).toEqual([403, "not_allowed"]);
    expect(code(await t.rig.call("GET", "/v1/bills", { token }))).toEqual([403, "not_allowed"]);
  }, TEST_TIMEOUT_MS);

  it("DEV-17 a token that HOLDS bills:read is still refused GET /v1/bills: the route carries no scope mark, so it is closed to tokens", async () => {
    const { token } = await tokenOf(["bills:read", "bills:write"]);
    const res = await t.rig.call("GET", "/v1/bills", { token });
    expect(code(res)).toEqual([403, "not_allowed"]);
    expect((res.body as { error: { message: string } }).error.message).toMatch(/not marked public/);
  }, TEST_TIMEOUT_MS);

  it("DEV-29 a read-only token is refused a write even when its scope would allow it", async () => {
    const { token } = await tokenOf(["custom_records:write"]);
    t.rig.sql(`UPDATE dev_token SET read_only = true WHERE token_sha256 = encode(sha256('${token}'::bytea), 'hex')`);
    expect(code(await t.rig.call("POST", "/v1/custom-records/tables", { token, body: { kind: "custom", apiName: "ro_try", label: "No" } }))).toEqual([403, "not_allowed"]);
    expect(t.rig.sql(`SELECT count(*) FROM custom_table WHERE api_name = 'ro_try'`)[0]?.[0]).toBe("0");
  }, TEST_TIMEOUT_MS);

  it("DEV-11 a revoked token, and a token of a paused app, answer signed_out on their next call", async () => {
    const a = await tokenOf(["custom_records:read"]);
    expectStatus(await t.rig.call("POST", "/v1/oauth/revoke", { body: { token: a.token, client_id: a.clientId, client_secret: a.secret } }), 200, "revokeToken");
    expect(code(await t.rig.call("GET", "/v1/custom-records/tables", { token: a.token }))).toEqual([401, "signed_out"]);
    const b = await tokenOf(["custom_records:read"]);
    expectStatus(await t.rig.call("POST", `/v1/developer/apps/${b.appId}/state`, { token: marc.token, body: { state: "pause" } }), 200, "setDevAppState pause");
    expect(code(await t.rig.call("GET", "/v1/custom-records/tables", { token: b.token }))).toEqual([401, "signed_out"]);
  }, TEST_TIMEOUT_MS);

  it("DEV-11 an EXPIRED token answers signed_out", async () => {
    const value = newTokenValue("tramp_org_tok_");
    const { app } = await seedApp(t.db, { org: t.ids.org, maker: t.ids.marc, grantTypes: ["client_credentials"], scopes: ["custom_records:read"] });
    await insertToken(t.db.pool, {
      id: newV2Id("dtk"), organisationId: t.ids.org, appId: app.id, agentId: null, linkId: null, actsAs: t.ids.marc, kind: "access", prefix: "tramp_org_tok_",
      tokenSha256: sha256(value), scopes: ["custom_records:read"], readOnly: false, parentRefreshId: null, expiresAt: "2026-11-01T09:00:00+01:00", revokedAt: null, lastUsedAt: null,
    });
    expect(code(await t.rig.call("GET", "/v1/custom-records/tables", { token: value }))).toEqual([401, "signed_out"]);
  }, TEST_TIMEOUT_MS);

  it("a token of ANOTHER organisation never reaches this organisation's records", async () => {
    expectStatus(await t.rig.call("POST", "/v1/custom-records/tables", { token: marc.token, body: { kind: "custom", apiName: "demo_only", label: "Demo" } }), 201, "createCustomTable (demo group)");
    const lead = t.rig.sql(`SELECT id, organisation_id FROM person WHERE email = 'lotte@verhaegen-example.test'`)[0] as [string, string];
    expect(lead[1]).not.toBe(t.ids.org);
    const { app, secret } = await seedApp(t.db, { org: lead[1], maker: lead[0], grantTypes: ["client_credentials"], scopes: ["custom_records:read"] });
    const tok = await t.rig.call("POST", "/v1/oauth/token", { body: { grant_type: "client_credentials", client_id: app.clientId, client_secret: secret } });
    const other = (tok.body as { access_token: string }).access_token;
    const tables = await t.rig.call("GET", "/v1/custom-records/tables", { token: other });
    expect((tables.body as { items: Array<{ apiName: string }> }).items.map((i) => i.apiName)).not.toContain("demo_only");
    expect(code(await t.rig.call("GET", "/v1/custom-records/tables/demo_only/rows", { token: other }))).toEqual([404, "not_found"]);
  }, TEST_TIMEOUT_MS);

  it("DEV-27 a usage row with no model and no cost answers invalid and writes nothing; a good row is written as inbound", async () => {
    const { token } = await tokenOf(["ai_usage:write"]);
    const before = t.rig.sql(`SELECT count(*) FROM ai_usage`)[0]?.[0];
    expect(code(await t.rig.call("POST", "/v1/ai-usage/unified", { token, body: { rows: [{ usageDate: "2026-11-16", model: "m1" }, { usageDate: "2026-11-16", inputTokens: 5 }] } }))).toEqual([400, "invalid"]);
    expect(t.rig.sql(`SELECT count(*) FROM ai_usage`)[0]?.[0]).toBe(before);
    expectStatus(await t.rig.call("POST", "/v1/ai-usage/unified", { token, body: { rows: [{ usageDate: "2026-11-16", model: "claude-sonnet", providerUserEmail: "camille@centres-example.test", inputTokens: 1200 }] } }), 200, "postAiUsage");
    const row = t.rig.sql(`SELECT source, person_id, dev_token_id IS NOT NULL FROM ai_usage WHERE model = 'claude-sonnet'`)[0];
    expect(row).toEqual(["inbound", t.ids.camille, "t"]);
    expect(code(await t.rig.call("POST", "/v1/ai-usage/unified", { token: marc.token, body: { rows: [{ usageDate: "2026-11-16", model: "m2" }] } }))).toEqual([403, "not_allowed"]);
    const without = (await tokenOf(["custom_records:read"])).token;
    const refused = await t.rig.call("POST", "/v1/ai-usage/unified", { token: without, body: { rows: [{ usageDate: "2026-11-16", model: "m3" }] } });
    expect(code(refused)).toEqual([403, "not_allowed"]);
    expect((refused.body as { error: { message: string } }).error.message).toMatch(/holds no ai_usage:write/);
  }, TEST_TIMEOUT_MS);
});
