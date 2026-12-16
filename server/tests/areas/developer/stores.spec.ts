import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getWebhook } from "../../../src/areas/developer/adapters/webhook-store.js";
import type { NoticeSender } from "../../../src/areas/developer/adapters/notice-sender.js";
import { fetchNoticeSender } from "../../../src/areas/developer/adapters/notice-sender.js";
import { secretBoxOf } from "../../../src/areas/developer/domain/secret-box.js";
import { signatureOf } from "../../../src/areas/developer/domain/webhook.js";
import { createWebhook } from "../../../src/areas/developer/usecases/create-webhook.js";
import { deliverNotice } from "../../../src/areas/developer/usecases/deliver-notice.js";
import { exchangeAuthCode } from "../../../src/areas/developer/usecases/exchange-auth-code.js";
import { verifyWebhook } from "../../../src/areas/developer/usecases/verify-webhook.js";
import { expectStatus, MARC, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS } from "../../high-risk/rig.js";
import type { SignedIn } from "../../high-risk/rig.js";
import { seedApp, startDevRig } from "./setup.js";
import type { DevRig } from "./setup.js";

/** These cases run on the real tables of 0003 (auth_code, webhook, webhook_delivery). */
let t: DevRig;
let marc: SignedIn;
beforeAll(async () => {
  t = await startDevRig("stores");
  marc = await t.rig.signIn(MARC);
}, RIG_TIMEOUT_MS);
afterAll(async () => t?.close(), RIG_TIMEOUT_MS);

const box = secretBoxOf("test-only-key-of-the-developer-fixture-tests-0001");
const clockAt = (now: string) => ({ today: () => now.slice(0, 10), now: () => now });
const codeOf = async (p: Promise<unknown>): Promise<string> => p.then(() => "resolved", (e: { code?: string }) => e.code ?? String(e));

describe("consent and code (DEV-08)", () => {
  it("DEV-08 a code used twice, or after 5 minutes, answers invalid", async () => {
    const redirect = "https://bridge.lumen.example/cb";
    const { app, secret } = await seedApp(t.db, { org: t.ids.org, maker: t.ids.marc, grantTypes: ["authorization_code"], scopes: ["bills:read"], redirectUris: [redirect] });
    const consent = async () => {
      const res = await t.rig.call("POST", "/v1/oauth/authorize", { token: marc.token, body: { client_id: app.clientId, redirect_uri: redirect, scopes: ["bills:read"], state: "s1" } });
      expectStatus(res, 200, "giveConsent");
      return new URL((res.body as { redirectTo: string }).redirectTo).searchParams.get("code") as string;
    };
    const code = await consent();
    const exchange = (c: string) => t.rig.call("POST", "/v1/oauth/token", { body: { grant_type: "authorization_code", client_id: app.clientId, client_secret: secret, code: c, redirect_uri: redirect } });
    const first = await exchange(code);
    expectStatus(first, 201, "createToken (code)");
    expect((first.body as { refresh_token: string }).refresh_token.startsWith("tramp_refresh_")).toBe(true);
    const again = await exchange(code);
    expect([again.status, (again.body as { error: { code: string; message: string } }).error.message]).toEqual([400, "invalid_grant: this code was already used"]);
    const late = await consent();
    expect(await codeOf(exchangeAuthCode({ db: t.db, clock: clockAt("2026-11-18T12:00:00+01:00") }, app, { code: late, redirectUri: redirect }))).toBe("invalid");
    // A redirect address not registered exactly makes no code and never redirects.
    const evil = await t.rig.call("POST", "/v1/oauth/authorize", { token: marc.token, body: { client_id: app.clientId, redirect_uri: "https://evil.example/cb", scopes: ["bills:read"], state: "s1" } });
    expect([evil.status, (evil.body as { error: { message: string } }).error.message.startsWith("This link is not valid")]).toEqual([400, true]);
  }, TEST_TIMEOUT_MS);
});

describe("notice subscriptions (DEV-18 to DEV-20)", () => {
  const posts: Array<{ url: string; rawBody: string }> = [];
  const recorder: NoticeSender = { post: async (p) => (posts.push(p), { status: 200, durationMs: 1, error: null }) };
  const deps = () => ({ db: t.db.pool, box, sender: recorder, clock: clockAt("2026-11-17T10:00:00+01:00") });
  const body = (extraHeaders: Record<string, string>) => ({ endpointUrl: "https://hooks.aurore.example/tramp", eventTypes: ["bill.approved"], extraHeaders });

  it("DEV-18 a sixth header, or a header named X-Tramp-Signature, answers invalid", async () => {
    const { app } = await seedApp(t.db, { org: t.ids.org, maker: t.ids.marc, grantTypes: ["client_credentials"], scopes: ["webhooks:write"] });
    const six = Object.fromEntries(["A", "B", "C", "D", "E", "F"].map((k) => [`X-${k}`, "1"]));
    expect(await codeOf(createWebhook(deps(), { organisationId: t.ids.org, appId: app.id, body: body(six) }))).toBe("invalid");
    expect(await codeOf(createWebhook(deps(), { organisationId: t.ids.org, appId: app.id, body: body({ "X-Tramp-Signature": "x" }) }))).toBe("invalid");
    expect(await codeOf(createWebhook(deps(), { organisationId: t.ids.org, appId: app.id, body: { ...body({}), endpointUrl: "https://10.0.0.5/hook" } }))).toBe("invalid");
    const ok = await createWebhook(deps(), { organisationId: t.ids.org, appId: app.id, body: body({ "X-Env": "prod" }) });
    expect(ok.state).toBe("pending_verification");
  }, TEST_TIMEOUT_MS);

  it("DEV-19 a wrong challenge leaves the subscription pending_verification and sends nothing", async () => {
    const { app } = await seedApp(t.db, { org: t.ids.org, maker: t.ids.marc, grantTypes: ["client_credentials"], scopes: ["webhooks:write"] });
    posts.length = 0;
    const hook = await createWebhook(deps(), { organisationId: t.ids.org, appId: app.id, body: body({}) });
    expect(posts.length).toBe(1);
    const challenge = (JSON.parse(posts[0]?.rawBody ?? "{}") as { object: { challenge: string } }).object.challenge;
    expect(await codeOf(verifyWebhook(deps(), { organisationId: t.ids.org, webhookId: hook.id, challenge: "wrong" }))).toBe("invalid");
    expect((await getWebhook(t.db.pool, t.ids.org, hook.id))?.state).toBe("pending_verification");
    expect(posts.length).toBe(1);
    expect((await verifyWebhook(deps(), { organisationId: t.ids.org, webhookId: hook.id, challenge })).webhook.state).toBe("active");
  }, TEST_TIMEOUT_MS);

  it("DEV-20 the receiver recomputes the signature with the subscription secret and gets the same value", async () => {
    const got: Array<{ signature: string; id: string; raw: string }> = [];
    const server = createServer((req, res) => {
      let raw = "";
      req.on("data", (c: Buffer) => (raw += c.toString("utf8")));
      req.on("end", () => (got.push({ signature: String(req.headers["x-tramp-signature"]), id: String(req.headers["x-tramp-webhook-id"]), raw }), res.end("ok")));
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    try {
      const { app } = await seedApp(t.db, { org: t.ids.org, maker: t.ids.marc, grantTypes: ["client_credentials"], scopes: ["webhooks:write"] });
      const created = await createWebhook(deps(), { organisationId: t.ids.org, appId: app.id, body: body({}) });
      // The receiver is on this machine: the row's address is pointed at it after creation (creation refuses inside addresses).
      await t.db.pool.query(`UPDATE webhook SET endpoint_url = $1, state = 'active' WHERE id = $2`, [`http://127.0.0.1:${(server.address() as AddressInfo).port}/hook`, created.id]);
      const hook = await getWebhook(t.db.pool, t.ids.org, created.id);
      const notice = { id: "whe_demonotice01", type: "bill.approved", createdAt: "2026-11-17T10:00:00+01:00", organisationId: t.ids.org, object: { billId: "bill_delvaux01" } };
      const row = await deliverNotice({ ...deps(), sender: fetchNoticeSender }, { webhook: hook!, notice, attempt: 1 });
      expect(row.outcome).toBe("ok");
      expect(got[0]?.signature).toBe(signatureOf(created.secret, got[0]?.raw ?? ""));
      expect(got[0]?.signature).not.toBe(signatureOf(`${created.secret}x`, got[0]?.raw ?? ""));
      expect(got[0]?.id).toBe(notice.id);
      const log = await t.rig.call("GET", `/v1/webhooks/${created.id}/deliveries`, { token: marc.token });
      expect((log.body as { items: Array<{ outcome: string; attempt: number }> }).items.map((d) => [d.outcome, d.attempt])).toEqual([["ok", 1]]);
    } finally {
      server.close();
    }
  }, TEST_TIMEOUT_MS);
});
