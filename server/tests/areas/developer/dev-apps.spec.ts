import { V2 } from "@tramp/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SCOPES } from "../../../src/areas/developer/domain/scopes.js";
import { expectStatus, MARC, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS } from "../../high-risk/rig.js";
import type { SignedIn } from "../../high-risk/rig.js";
import { startDevRig } from "./setup.js";
import type { DevRig } from "./setup.js";

let t: DevRig;
let marc: SignedIn;
beforeAll(async () => {
  t = await startDevRig("devapps");
  marc = await t.rig.signIn(MARC);
}, RIG_TIMEOUT_MS);
afterAll(async () => t?.close(), RIG_TIMEOUT_MS);

describe("developer apps (docs/spec/developer-platform.md section 3)", () => {
  it("DEV-01 the secret is shown once: the app page shows its last 4 characters and no route reveals the whole secret", async () => {
    const created = await t.rig.call("POST", "/v1/developer/apps", {
      token: marc.token,
      body: { name: "Aurore month report", reach: "organisation", grantTypes: ["client_credentials"], scopes: ["movements:read", "bills:read", "webhooks:write"], termsAccepted: true },
    });
    expectStatus(created, 201, "createDevApp");
    const app = created.body as { id: string; clientSecret: string; secretHint: string; state: string };
    expect(app.clientSecret.length).toBeGreaterThan(20);
    expect(app.secretHint).toBe(app.clientSecret.slice(-4));
    expect(app.state).toBe("active");
    const shown = await t.rig.call("GET", `/v1/developer/apps/${app.id}`, { token: marc.token });
    expectStatus(shown, 200, "getDevApp");
    expect(shown.body).toMatchObject({ id: app.id, secretHint: app.secretHint });
    expect(shown.text).not.toContain(app.clientSecret);
    expect(Object.keys(shown.body as object)).not.toContain("secretSha256");
    const listed = await t.rig.call("GET", "/v1/developer/apps", { token: marc.token });
    expect(listed.text).not.toContain(app.clientSecret);
    // Nothing stored holds the secret itself: only its SHA-256 (the event log row of the write included).
    expect(t.rig.sql(`SELECT count(*) FROM dev_app WHERE id = '${app.id}' AND secret_sha256 = '${app.clientSecret}'`)[0]?.[0]).toBe("0");
    expect(t.rig.sql(`SELECT count(*) FROM event_log WHERE record_id = '${app.id}'`)[0]?.[0]).toBe("1");
    expect(t.rig.sql(`SELECT count(*) FROM event_log WHERE row_to_json(event_log)::text LIKE '%${app.clientSecret}%'`)[0]?.[0]).toBe("0");
  }, TEST_TIMEOUT_MS);

  it("DEV-01 a member may not create an app (manage_developer is the admin's)", async () => {
    const camille = await t.rig.signIn("camille@centres-example.test");
    const refused = await t.rig.call("POST", "/v1/developer/apps", {
      token: camille.token,
      body: { name: "Camille's app", reach: "person", grantTypes: ["client_credentials"], scopes: ["bills:read"], termsAccepted: true },
    });
    expect([refused.status, (refused.body as { error: { code: string } }).error.code]).toEqual([403, "not_allowed"]);
  }, TEST_TIMEOUT_MS);

  it("DEV-49 every route of the route table that names a scope names one of section 7.3", () => {
    const wrong = V2.V2_ROUTES.filter((r) => r.scope !== null && !SCOPES.includes(r.scope)).map((r) => `${r.operationId}: ${r.scope}`);
    expect(wrong).toEqual([]);
  });

  it("contract drift: every route of v2-developer answers (no 404); the built ones answer no 501", async () => {
    const WAITING = new Set(["applyProduction", "listListedApps"]);
    const BUILT = new Set(V2.v2RoutesOfFile("v2-developer").map((r) => r.operationId).filter((o) => !WAITING.has(o)));
    const wrong: string[] = [];
    for (const r of V2.v2RoutesOfFile("v2-developer")) {
      const url = r.path.replace(/\{appId\}/g, "dap_nosuchapp01").replace(/\{([A-Za-z]+)\}/g, "x_demo0001");
      const res = await t.rig.call(r.method, url, { token: marc.token, ...(r.method === "GET" || r.method === "DELETE" ? {} : { body: {} }) });
      const code = (res.body as { error?: { code?: string; message?: string } } | null)?.error;
      if (res.status === 404 && code?.message?.startsWith("no route")) wrong.push(`${r.operationId}: not served`);
      if (BUILT.has(r.operationId) && res.status === 501) wrong.push(`${r.operationId}: 501`);
      if (!BUILT.has(r.operationId) && res.status === 501 && !/needs|production copy/.test(code?.message ?? "")) wrong.push(`${r.operationId}: 501 without naming what it waits for`);
    }
    expect(wrong).toEqual([]);
  }, TEST_TIMEOUT_MS);
});
