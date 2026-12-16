import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { expectStatus, MARC, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS } from "../../high-risk/rig.js";
import type { Answer, SignedIn } from "../../high-risk/rig.js";
import { noticeSink } from "../../../src/areas/developer/adapters/notice-sink.js";
import { secretBoxOf } from "../../../src/areas/developer/domain/secret-box.js";
import { signatureOf } from "../../../src/areas/developer/domain/webhook.js";
import { seedApp, startDevRig, TEST_SECRET_KEY } from "./setup.js";
import type { DevRig } from "./setup.js";

/** The routes the core seams switched on: the redirect allowlist (0004), the two shared-name resolvers, sealed webhook secrets. */
let t: DevRig;
let marc: SignedIn;
beforeAll(async () => {
  t = await startDevRig("seams");
  marc = await t.rig.signIn(MARC);
}, RIG_TIMEOUT_MS);
afterAll(async () => t?.close(), RIG_TIMEOUT_MS);

const code = (a: Answer) => [a.status, (a.body as { error?: { code?: string } } | null)?.error?.code];

describe("switched on by the core seams", () => {
  it("DEV-32 a custom MCP client's redirect address works at consent only once it is on the organisation's allowlist", async () => {
    const gateway = "https://gateway.lumen.example/cb";
    const { app } = await seedApp(t.db, { org: t.ids.org, maker: t.ids.marc, grantTypes: ["authorization_code"], scopes: ["bills:read"], builtin: "mcp" });
    const consent = () => t.rig.call("POST", "/v1/oauth/authorize", { token: marc.token, body: { client_id: app.clientId, redirect_uri: gateway, scopes: ["bills:read"], state: "s9" } });
    expect(code(await consent())).toEqual([400, "invalid"]);
    expect(code(await t.rig.call("POST", "/v1/developer/redirects", { token: marc.token, body: { uri: "http://gateway.lumen.example/cb" } }))).toEqual([400, "invalid"]);
    const allowed = await t.rig.call("POST", "/v1/developer/redirects", { token: marc.token, body: { uri: gateway } });
    expectStatus(allowed, 200, "allowRedirect");
    expect((allowed.body as { allowedRedirectUris: string[] }).allowedRedirectUris).toEqual([gateway]);
    expectStatus(await consent(), 200, "giveConsent after the allowlist");
  }, TEST_TIMEOUT_MS);

  it("DEV-32 a third-party app never uses the organisation's allowlist; allowRedirect takes http only for localhost and 127.0.0.1", async () => {
    const listed = "https://gateway.lumen.example/cb3";
    expectStatus(await t.rig.call("POST", "/v1/developer/redirects", { token: marc.token, body: { uri: listed } }), 200, "allowRedirect");
    const third = await seedApp(t.db, { org: t.ids.org, maker: t.ids.marc, grantTypes: ["authorization_code"], scopes: ["bills:read"], redirectUris: ["https://bridge.lumen.example/cb"] });
    const at = (app: { clientId: string }, uri: string) => t.rig.call("POST", "/v1/oauth/authorize", { token: marc.token, body: { client_id: app.clientId, redirect_uri: uri, scopes: ["bills:read"], state: "s3" } });
    expect(code(await at(third.app, listed))).toEqual([400, "invalid"]);
    const mcp = await seedApp(t.db, { org: t.ids.org, maker: t.ids.marc, grantTypes: ["authorization_code"], scopes: ["bills:read"], builtin: "mcp" });
    expect(code(await at(mcp.app, `${listed}/`))).toEqual([400, "invalid"]);
    const add = (uri: string) => t.rig.call("POST", "/v1/developer/redirects", { token: marc.token, body: { uri } });
    for (const ok of ["http://localhost:8080/cb", "http://127.0.0.1/cb"]) expectStatus(await add(ok), 200, `allowRedirect ${ok}`);
    for (const bad of ["ftp://gateway.lumen.example/cb", "javascript:alert(1)", "http://localhost.evil.example/cb", "http://127.0.0.1.evil.example/cb"]) {
      expect([bad, ...code(await add(bad))]).toEqual([bad, 400, "invalid"]);
    }
  }, TEST_TIMEOUT_MS);

  it("getTask and checkDomain reach their handlers through the resolvers of their own prefixes", async () => {
    t.rig.sql(`INSERT INTO dev_task (id, organisation_id, kind, state, rows, created_at) VALUES ('tsk_devtask0001', '${t.ids.org}', 'invite_people', 'succeeded', '[]', now())`);
    const task = await t.rig.call("GET", "/v1/tasks/tsk_devtask0001", { token: marc.token });
    expectStatus(task, 200, "getTask");
    expect(code(await t.rig.call("GET", "/v1/tasks/tsk_nosuchtask01", { token: marc.token }))).toEqual([404, "not_found"]);
    const domain = await t.rig.call("POST", "/v1/developer/domains", { token: marc.token, body: { domain: "tramp-test.invalid" } });
    expectStatus(domain, 201, "addDomain");
    const checked = await t.rig.call("POST", `/v1/developer/domains/${(domain.body as { id: string }).id}/check`, { token: marc.token });
    expect(checked.status === 200 || code(checked)[1] === "upstream_down").toBe(true);
  }, TEST_TIMEOUT_MS);

  it("APR-53 a subscription to approval.approved, or to approval.rejected, is accepted; an unknown type is still refused", async () => {
    const { app } = await seedApp(t.db, { org: t.ids.org, maker: t.ids.marc, grantTypes: ["client_credentials"], scopes: ["webhooks:write"] });
    const subscribe = (type: string) => t.rig.call("POST", "/v1/webhooks", { token: marc.token, body: { appId: app.id, endpointUrl: "https://hooks.erp.example/tramp", eventTypes: [type] } });
    for (const type of ["approval.approved", "approval.rejected"]) expectStatus(await subscribe(type), 201, `createWebhook ${type}`);
    expect(code(await subscribe("approval.approved_later"))).toEqual([400, "invalid"]);
    expect(t.rig.sql(`SELECT count(*) FROM webhook WHERE app_id = '${app.id}'`)[0]?.[0]).toBe("2");
  }, TEST_TIMEOUT_MS);

  it("DEV-18 and DEV-23 a token creates a subscription with its sealed secret; a mock notice reaches only active subscriptions of its type", async () => {
    const url = "https://hooks.aurore.example/tramp";
    const { app, secret } = await seedApp(t.db, { org: t.ids.org, maker: t.ids.marc, grantTypes: ["client_credentials"], scopes: ["webhooks:write"] });
    const tok = await t.rig.call("POST", "/v1/oauth/token", { body: { grant_type: "client_credentials", client_id: app.clientId, client_secret: secret } });
    const token = (tok.body as { access_token: string }).access_token;
    const made = await t.rig.call("POST", "/v1/webhooks", { token, body: { endpointUrl: url, eventTypes: ["bill.approved"] } });
    expectStatus(made, 201, "createWebhook (token)");
    const hook = made.body as { id: string; secret: string; state: string; appId: string };
    expect([hook.state, hook.appId, hook.secret.startsWith("whsec_")]).toEqual(["pending_verification", app.id, true]);
    const sealed = t.rig.sql(`SELECT secret_encrypted FROM webhook WHERE id = '${hook.id}'`)[0]?.[0] as string;
    expect(sealed).not.toContain(hook.secret);
    expect(sealed).not.toBe(Buffer.from(hook.secret, "utf8").toString("base64"));
    expect(secretBoxOf(TEST_SECRET_KEY).open(Buffer.from(sealed, "base64"))).toBe(hook.secret);
    const second = await seedApp(t.db, { org: t.ids.org, maker: t.ids.marc, grantTypes: ["client_credentials"], scopes: ["webhooks:write"] });
    const named = await t.rig.call("POST", "/v1/webhooks", { token, body: { endpointUrl: "https://hooks.aurore.example/x", eventTypes: ["bill.paid"], appId: second.app.id } });
    expect(code(named)).toEqual([400, "invalid"]);
    expect(t.rig.sql(`SELECT count(*) FROM webhook WHERE app_id = '${second.app.id}'`)[0]?.[0]).toBe("0");
    // Verified through the real path: the challenge tramp posted (to the rig's notice sink) is sent back.
    const challenge = (JSON.parse(noticeSink.to(url).at(-1)?.rawBody ?? "{}") as { object?: { challenge?: string } }).object?.challenge;
    expectStatus(await t.rig.call("POST", `/v1/webhooks/${hook.id}/verify`, { token, body: { challenge } }), 200, "verifyWebhook");
    const mock = await t.rig.call("POST", "/v1/webhooks/mock-event", { token, body: { eventType: "bill.approved", objectId: "bill_demo0001" } });
    const got = noticeSink.to(url).slice(1);
    expect([mock.status, (mock.body as { reached: number }).reached, got.length]).toEqual([200, 1, 1]);
    expect(got[0]?.headers["x-tramp-signature"]).toBe(signatureOf(hook.secret, got[0]?.rawBody ?? ""));
    const other = await t.rig.call("POST", "/v1/webhooks/mock-event", { token, body: { eventType: "bill.paid" } });
    expect([(other.body as { reached: number }).reached, noticeSink.to(url).length]).toEqual([0, 2]);
  }, TEST_TIMEOUT_MS);
});
