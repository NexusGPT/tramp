import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { noticeSink } from "../../../src/areas/developer/adapters/notice-sink.js";
import { areaPort } from "../../../src/ports/v2/index.js";
import { expectStatus, MARC, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS } from "../../high-risk/rig.js";
import type { Answer, SignedIn } from "../../high-risk/rig.js";
import { seedApp, startDevRig } from "./setup.js";
import type { DevRig } from "./setup.js";

/** Who a notice reaches: never another organisation; a session's mock notice only its named app; ids and kinds only. */
const LOTTE = "lotte@verhaegen-example.test"; // finance lead of the team organisation of the seed
let t: DevRig;
let marc: SignedIn;
let lotte: SignedIn;
let other: { org: string; lead: string };
beforeAll(async () => {
  t = await startDevRig("reach");
  marc = await t.rig.signIn(MARC);
  lotte = await t.rig.signIn(LOTTE);
  const [lead, org] = t.rig.sql(`SELECT id, organisation_id FROM person WHERE email = '${LOTTE}'`)[0] as [string, string];
  other = { org, lead };
}, RIG_TIMEOUT_MS);
afterAll(async () => t?.close(), RIG_TIMEOUT_MS);

const code = (a: Answer) => [a.status, (a.body as { error?: { code?: string } } | null)?.error?.code];
const appOf = async (org: string, maker: string) => (await seedApp(t.db, { org, maker, grantTypes: ["client_credentials"], scopes: ["webhooks:write"] })).app.id;

/** A subscription verified through the real path: the challenge tramp posted to the sink, sent back. */
async function verified(who: SignedIn, app: string, url: string, eventTypes: string[]): Promise<string> {
  const made = await t.rig.call("POST", "/v1/webhooks", { token: who.token, body: { appId: app, endpointUrl: url, eventTypes } });
  expectStatus(made, 201, "createWebhook");
  const id = (made.body as { id: string }).id;
  const challenge = (JSON.parse(noticeSink.to(url).at(-1)?.rawBody ?? "{}") as { object?: { challenge?: string } }).object?.challenge;
  expectStatus(await t.rig.call("POST", `/v1/webhooks/${id}/verify`, { token: who.token, body: { challenge } }), 200, "verifyWebhook");
  return id;
}

describe("who a developer notice reaches", () => {
  it("an active, verified subscription of ANOTHER organisation listing the same type gets nothing, by emit or by a mock notice", async () => {
    const [mine, theirs] = ["https://hooks.erp.example/mine", "https://hooks.erp.example/theirs"];
    const myApp = await appOf(t.ids.org, t.ids.marc);
    await verified(marc, myApp, mine, ["approval.approved"]);
    await verified(lotte, await appOf(other.org, other.lead), theirs, ["approval.approved"]);
    await areaPort("webhooks").emit({ organisationId: t.ids.org, entityId: null, type: "approval.approved", object: { flowId: "aflw_demoflow02", subjectType: "bill", subjectId: "bill_dt2026118" }, eventLogId: null });
    expectStatus(await t.rig.call("POST", "/v1/webhooks/mock-event", { token: marc.token, body: { eventType: "approval.approved", appId: myApp } }), 200, "mockWebhookEvent");
    expect([noticeSink.to(mine).length, noticeSink.to(theirs).length]).toEqual([3, 1]);
  }, TEST_TIMEOUT_MS);

  it("a session's mock notice names its app and reaches only that app's subscriptions; a name, an amount or a free kind in its metadata is refused", async () => {
    const [a, b] = [await appOf(t.ids.org, t.ids.marc), await appOf(t.ids.org, t.ids.marc)];
    const [ua, ub] = ["https://hooks.erp.example/app-a", "https://hooks.erp.example/app-b"];
    await verified(marc, a, ua, ["bill.paid"]);
    await verified(marc, b, ub, ["bill.paid"]);
    const mock = (body: Record<string, unknown>) => t.rig.call("POST", "/v1/webhooks/mock-event", { token: marc.token, body: { eventType: "bill.paid", ...body } });
    expect(code(await mock({}))).toEqual([400, "invalid"]);
    for (const objectMetadata of [{ supplierName: "Delvaux" }, { amount: 1633.46 }, { subjectType: "delvaux" }]) {
      expect([objectMetadata, ...code(await mock({ appId: a, objectMetadata }))]).toEqual([objectMetadata, 400, "invalid"]);
    }
    expect([noticeSink.to(ua).length, noticeSink.to(ub).length]).toEqual([1, 1]);
    const sent = await mock({ appId: a, objectId: "bill_demo0002", objectMetadata: { subjectType: "bill" } });
    expect([sent.status, (sent.body as { reached: number }).reached]).toEqual([200, 1]);
    expect([noticeSink.to(ua).length, noticeSink.to(ub).length]).toEqual([2, 1]);
    expect((JSON.parse(noticeSink.to(ua)[1]?.rawBody ?? "{}") as { object: unknown }).object).toEqual({ id: "bill_demo0002", subjectType: "bill", mock: true });
  }, TEST_TIMEOUT_MS);
});
