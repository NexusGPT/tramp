import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { noticeSink } from "../../../src/areas/developer/adapters/notice-sink.js";
import { areaPort } from "../../../src/ports/v2/index.js";
import { expectStatus, MARC, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS } from "../../high-risk/rig.js";
import type { Answer, SignedIn } from "../../high-risk/rig.js";
import { seedApp, startDevRig } from "./setup.js";
import type { DevRig } from "./setup.js";

/**
 * Another organisation's webhook, its deliveries and its app: every route of this part that takes their id answers not
 * found. Each body is valid, so the answer comes from the organisation check, not from the input check.
 */
const LOTTE = "lotte@verhaegen-example.test"; // finance lead of the team organisation of the seed
let t: DevRig;
let marc: SignedIn;
let lotte: SignedIn;
beforeAll(async () => {
  t = await startDevRig("otherorg");
  marc = await t.rig.signIn(MARC);
  lotte = await t.rig.signIn(LOTTE);
}, RIG_TIMEOUT_MS);
afterAll(async () => t?.close(), RIG_TIMEOUT_MS);

const code = (a: Answer) => [a.status, (a.body as { error?: { code?: string } } | null)?.error?.code];

describe("another organisation's ids", () => {
  it("a webhook, its deliveries and an app of another organisation answer not found on every route, and stay unchanged", async () => {
    const [lead, org] = t.rig.sql(`SELECT id, organisation_id FROM person WHERE email = '${LOTTE}'`)[0] as [string, string];
    expect(org).not.toBe(t.ids.org);
    const app = (await seedApp(t.db, { org, maker: lead, grantTypes: ["client_credentials"], scopes: ["webhooks:write"] })).app.id;
    const url = "https://hooks.verhaegen.example/tramp";
    const made = await t.rig.call("POST", "/v1/webhooks", { token: lotte.token, body: { appId: app, endpointUrl: url, eventTypes: ["approval.approved"] } });
    expectStatus(made, 201, "createWebhook (Lotte)");
    const hook = (made.body as { id: string }).id;
    const challenge = (JSON.parse(noticeSink.to(url).at(-1)?.rawBody ?? "{}") as { object?: { challenge?: string } }).object?.challenge;
    expectStatus(await t.rig.call("POST", `/v1/webhooks/${hook}/verify`, { token: lotte.token, body: { challenge } }), 200, "verifyWebhook (Lotte)");
    await areaPort("webhooks").emit({ organisationId: org, entityId: null, type: "approval.approved", object: { flowId: "aflw_teamflow01" }, eventLogId: null });
    const theirs = await t.rig.call("GET", `/v1/webhooks/${hook}/deliveries`, { token: lotte.token });
    expect((theirs.body as { items: unknown[] }).items.length, "control: Lotte sees her delivery").toBe(1);
    const rows = () => t.rig.sql(`SELECT (SELECT md5(w::text) FROM webhook w WHERE id = '${hook}'), (SELECT md5(a::text) FROM dev_app a WHERE id = '${app}')`)[0];
    const before = rows();
    const calls: Array<[string, string, unknown?]> = [
      ["GET", `/v1/webhooks/${hook}`], ["DELETE", `/v1/webhooks/${hook}`], ["GET", `/v1/webhooks/${hook}/deliveries`], ["POST", `/v1/webhooks/${hook}/verify`, { challenge }],
      ["GET", `/v1/developer/apps/${app}`], ["PATCH", `/v1/developer/apps/${app}`, { name: "Taken over" }], ["POST", `/v1/developer/apps/${app}/decision`, { decision: "refuse" }],
      ["PUT", `/v1/developer/apps/${app}/listing`, { stage: "build" }], ["POST", `/v1/developer/apps/${app}/production`, {}],
      ["POST", `/v1/developer/apps/${app}/secret`, {}], ["POST", `/v1/developer/apps/${app}/state`, { state: "pause" }],
    ];
    for (const [method, path, body] of calls) {
      const res = await t.rig.call(method, path, { token: marc.token, ...(body === undefined ? {} : { body }) });
      expect([method, path, ...code(res)]).toEqual([method, path, 404, "not_found"]);
    }
    expect(rows(), "their webhook and app are unchanged").toEqual(before);
  }, TEST_TIMEOUT_MS);
});
