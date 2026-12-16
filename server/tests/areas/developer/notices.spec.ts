import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { fetchNoticeSender } from "../../../src/areas/developer/adapters/notice-sender.js";
import { noticeSink } from "../../../src/areas/developer/adapters/notice-sink.js";
import { signatureOf } from "../../../src/areas/developer/domain/webhook.js";
import { areaPort } from "../../../src/ports/v2/index.js";
import { expectStatus, MARC, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS } from "../../high-risk/rig.js";
import type { SignedIn } from "../../high-risk/rig.js";
import { seedApp, startDevRig } from "./setup.js";
import type { DevRig } from "./setup.js";

/** AreaPorts.webhooks.emit (CORE-SEAMS-V2 "Developer notices"), the delivery answer, and the notice sink of every rig. */
let t: DevRig;
let marc: SignedIn;
beforeAll(async () => {
  t = await startDevRig("notices");
  marc = await t.rig.signIn(MARC);
}, RIG_TIMEOUT_MS);
afterAll(async () => t?.close(), RIG_TIMEOUT_MS);
afterEach(() => vi.unstubAllGlobals());

const FLOW = { flowId: "aflw_demoflow01", subjectType: "bill", subjectId: "bill_dt2026118" };
const emit = (type: string, object: Record<string, string>) => areaPort("webhooks").emit({ organisationId: t.ids.org, entityId: t.ids.aurore, type, object, eventLogId: null });
const appId = async () => (await seedApp(t.db, { org: t.ids.org, maker: t.ids.marc, grantTypes: ["client_credentials"], scopes: ["webhooks:write"] })).app.id;

/** A subscription by request; verified through the real path: tramp posts the challenge (to the sink), the app sends it back. */
async function subscribe(app: string, url: string, eventTypes: string[], verify: boolean) {
  const made = await t.rig.call("POST", "/v1/webhooks", { token: marc.token, body: { appId: app, endpointUrl: url, eventTypes } });
  expectStatus(made, 201, "createWebhook");
  const hook = made.body as { id: string; secret: string };
  const challenge = (JSON.parse(noticeSink.to(url).at(-1)?.rawBody ?? "{}") as { object?: { challenge?: string } }).object?.challenge;
  if (verify) expectStatus(await t.rig.call("POST", `/v1/webhooks/${hook.id}/verify`, { token: marc.token, body: { challenge } }), 200, "verifyWebhook");
  return hook;
}

describe("developer notices through the webhooks port", () => {
  it("a verified subscription of the type gets one signed delivery of ids only; a pending one and one of another type get none; the delivery answer names its type and ids", async () => {
    const app = await appId();
    const [a, b, c] = ["https://hooks.erp.example/a", "https://hooks.erp.example/b", "https://hooks.erp.example/c"];
    const verified = await subscribe(app, a, ["approval.approved"], true);
    await subscribe(app, b, ["approval.approved"], false);
    await subscribe(app, c, ["approval.rejected"], true);
    await emit("approval.approved", FLOW);
    expect([noticeSink.to(a).length, noticeSink.to(b).length, noticeSink.to(c).length]).toEqual([2, 1, 1]);
    const sent = noticeSink.to(a)[1]!;
    expect(JSON.parse(sent.rawBody)).toEqual({ id: expect.stringMatching(/^whe_[0-9a-z]{6,40}$/), type: "approval.approved", createdAt: expect.any(String), organisationId: t.ids.org, object: FLOW });
    expect(sent.headers["x-tramp-signature"]).toBe(signatureOf(verified.secret, sent.rawBody));
    const log = await t.rig.call("GET", `/v1/webhooks/${verified.id}/deliveries`, { token: marc.token });
    const items = (log.body as { items: Array<Record<string, unknown>> }).items;
    expect(items.map((d) => [d.outcome, d.attempt, d.eventType, d.objectIds])).toEqual([["ok", 1, "approval.approved", { flowId: FLOW.flowId, subjectId: FLOW.subjectId }]]);
    expect(t.rig.sql(`SELECT entity_id, type FROM webhook_event WHERE id = '${String(items[0]?.eventId)}'`)[0]).toEqual([t.ids.aurore, "approval.approved"]);
  }, TEST_TIMEOUT_MS);

  it("emit refuses a name, an amount or an unknown type before any write", async () => {
    const before = t.rig.sql(`SELECT count(*) FROM webhook_event`)[0]?.[0];
    const bad: Array<[string, Record<string, string>]> = [
      ["approval.approved", { ...FLOW, supplierName: "Delvaux" }],
      ["approval.approved", { ...FLOW, amount: "1633.46" }],
      ["approval.approved", { flowId: "aflw_demoflow01", subjectId: "Delvaux" }],
      ["approval.approved", { flowId: "aflw_demoflow01", subjectType: "Delvaux SA" }],
      ["approval.approved", { flowId: "aflw_demoflow01", subjectType: "delvaux" }],
      ["approval.paid", FLOW],
    ];
    for (const [type, object] of bad) await expect(emit(type, object), JSON.stringify(object)).rejects.toMatchObject({ code: "invalid" });
    expect(t.rig.sql(`SELECT count(*) FROM webhook_event`)[0]?.[0]).toBe(before);
  }, TEST_TIMEOUT_MS);

  it("no test reaches an outside address: a rig's sender is the sink, and the real sender throws for an outside address", async () => {
    const url = "https://hooks.erp.example/outside";
    await subscribe(await appId(), url, ["bill.paid"], false);
    expect(noticeSink.to(url).length).toBe(1);
    const fetchSpy = vi.fn(async () => new Response("ok"));
    vi.stubGlobal("fetch", fetchSpy);
    await expect(fetchNoticeSender.post({ url, headers: {}, rawBody: "{}" })).rejects.toThrow(/outside address/);
    expect(fetchSpy).not.toHaveBeenCalled();
    await expect(fetchNoticeSender.post({ url: "http://127.0.0.1:9/local", headers: {}, rawBody: "{}" })).resolves.toMatchObject({ status: 200 });
  }, TEST_TIMEOUT_MS);
});
