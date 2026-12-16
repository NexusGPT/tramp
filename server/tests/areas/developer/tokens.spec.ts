import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { insertToken } from "../../../src/areas/developer/adapters/dev-token-store.js";
import { newV2Id } from "../../../src/areas/developer/domain/basics.js";
import { newTokenValue, sha256 } from "../../../src/areas/developer/domain/secrets.js";
import { authenticateDevToken } from "../../../src/areas/developer/usecases/authenticate-dev-token.js";
import { requireTokenScope } from "../../../src/areas/developer/usecases/require-token-scope.js";
import { revokeLinkTokens } from "../../../src/areas/developer/usecases/revoke-link-tokens.js";
import { requireInputsInScope } from "../../../src/core/scope.js";
import { expectStatus, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS } from "../../high-risk/rig.js";
import { seedApp, startDevRig } from "./setup.js";
import type { DevRig } from "./setup.js";

let t: DevRig;
beforeAll(async () => {
  t = await startDevRig("tokens");
}, RIG_TIMEOUT_MS);
afterAll(async () => t?.close(), RIG_TIMEOUT_MS);

const clock = { today: () => "2026-11-17", now: () => "2026-11-17T10:00:00+01:00" };
const codeOf = async (p: Promise<unknown>): Promise<string> => p.then(() => "resolved", (e: { code?: string }) => e.code ?? String(e));

let linkCount = 0;
/**
 * A person's token on an AI tool link. The `ai_tool_link` row is ai-agents.md's record (svc-ai-helpers writes it at
 * consent); the test writes one directly, on tramp's built-in MCP app, as that part will.
 */
async function linkToken(t: DevRig, actsAs: string, scopes: string[], readOnly: boolean): Promise<{ value: string; linkId: string }> {
  const { app } = await seedApp(t.db, { org: t.ids.org, maker: t.ids.marc, grantTypes: ["authorization_code"], scopes, redirectUris: ["http://127.0.0.1/cb"] });
  const linkId = `atl_${(Date.now() + linkCount++).toString(36)}lk`;
  t.rig.sql(`INSERT INTO ai_tool_link (id, organisation_id, person_id, app_id, client_kind, client_name, access, scopes, created_at, ends_at, state)
    VALUES ('${linkId}', '${t.ids.org}', '${actsAs}', '${app.id}', 'mcp', 'Claude', '${readOnly ? "read_only" : "full"}', ARRAY['${scopes.join("','")}'], now(), now() + interval '30 days', 'active')`);
  const value = newTokenValue("tramp_user_tok_");
  await insertToken(t.db.pool, {
    id: newV2Id("dtk"), organisationId: t.ids.org, appId: app.id, agentId: null, linkId, actsAs, kind: "access", prefix: "tramp_user_tok_",
    tokenSha256: sha256(value), scopes, readOnly, parentRefreshId: null, expiresAt: "2026-12-17T10:00:00+01:00", revokedAt: null, lastUsedAt: null,
  });
  return { value, linkId };
}

describe("developer tokens (docs/spec/developer-platform.md section 3)", () => {
  it("DEV-07 a client credentials token of an app made by Camille gets not_found on a Cobalt record", async () => {
    const { app, secret } = await seedApp(t.db, { org: t.ids.org, maker: t.ids.camille, grantTypes: ["client_credentials"], scopes: ["movements:read", "bills:read"] });
    const res = await t.rig.call("POST", "/v1/oauth/token", { body: { grant_type: "client_credentials", client_id: app.clientId, client_secret: secret } });
    expectStatus(res, 201, "createToken");
    const answer = res.body as { access_token: string; expires_in: number; refresh_token?: string };
    expect(answer.access_token.startsWith("tramp_org_tok_")).toBe(true); // DEV-12
    expect([answer.expires_in, answer.refresh_token]).toEqual([864_000, undefined]);
    const auth = await authenticateDevToken(t.db, clock, answer.access_token);
    expect(auth.session.personId).toBe(t.ids.camille);
    expect(auth.session.entityIds).toContain(t.ids.aurore);
    expect(auth.session.entityIds).not.toContain(t.ids.cobalt);
    // The core's own scope check, run on the token's session, refuses the Cobalt record as a missing one.
    expect(await codeOf(requireInputsInScope(t.db, auth.session, [{ movementId: t.ids.cobaltMovement }]))).toBe("not_found");
    const wrong = await t.rig.call("POST", "/v1/oauth/token", { body: { grant_type: "client_credentials", client_id: app.clientId, client_secret: `${secret}x` } });
    expect([wrong.status, (wrong.body as { error: { code: string } }).error.code]).toEqual([401, "signed_out"]);
  }, TEST_TIMEOUT_MS);

  it("DEV-17 unit: requireTokenScope refuses a scope the token lacks, lets write cover read, and refuses a route with no scope", () => {
    const auth = { scopes: ["bills:read"], readOnly: false };
    expect(() => requireTokenScope(auth, { scope: "bills:write", write: true })).toThrow(/holds no bills:write/);
    expect(() => requireTokenScope(auth, { scope: "bills:read", write: false })).not.toThrow();
    expect(() => requireTokenScope({ scopes: ["bills:write"], readOnly: false }, { scope: "bills:read", write: false })).not.toThrow();
    expect(() => requireTokenScope(auth, { scope: null, write: false })).toThrow(/not marked public/);
  });

  it("DEV-28 Camille's MCP connection lists no Cobalt movement", async () => {
    const { value } = await linkToken(t, t.ids.camille, ["movements:read"], true);
    const auth = await authenticateDevToken(t.db, clock, value);
    expect(auth.session.entityIds).not.toContain(t.ids.cobalt);
    expect(await codeOf(requireInputsInScope(t.db, auth.session, [{ movementId: t.ids.cobaltMovement }]))).toBe("not_found");
  }, TEST_TIMEOUT_MS);

  it("DEV-29 a read-only connection's token is refused every write and keeps only read scopes", async () => {
    const { value } = await linkToken(t, t.ids.camille, ["expenses:read"], true);
    const auth = await authenticateDevToken(t.db, clock, value);
    expect(auth.readOnly).toBe(true);
    expect(() => requireTokenScope(auth, { scope: "expenses:write", write: true })).toThrow(/read-only connection/);
    expect(() => requireTokenScope({ ...auth, scopes: ["expenses:write"] }, { scope: "expenses:write", write: true })).toThrow(/read-only connection/);
  }, TEST_TIMEOUT_MS);

  it("DEV-34 after a link is revoked, its token answers signed_out on its next call", async () => {
    const { value, linkId } = await linkToken(t, t.ids.camille, ["movements:read"], true);
    expect((await authenticateDevToken(t.db, clock, value)).token.linkId).toBe(linkId);
    expect(await revokeLinkTokens(t.db.pool, t.ids.org, linkId, clock.now())).toBe(1);
    expect(await codeOf(authenticateDevToken(t.db, clock, value))).toBe("signed_out");
  }, TEST_TIMEOUT_MS);
});
