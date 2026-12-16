/**
 * HR-APR-18, docs/spec/approvals.md section 9: "A webhook leaks a client's or supplier's name":
 * "The `approval.approved` body of the Delvaux bill holds ids only: no 'Delvaux', no amount." (APR-53: each event
 * carries the flow id, subject type and subject id, never an amount or a name.) Built by the developer area.
 *
 * The subscription is verified through the real path: tramp posts its challenge to the address, the app sends it back.
 * No request leaves the machine: every rig's notice sender is the sink (developer notices, CORE-SEAMS-V2), and the
 * test reads what tramp posted there, besides the delivery log's answer.
 *
 * Red on a built service until the approvals part emits approval.approved at the flow's end (AreaPorts.webhooks.emit).
 * Fails on a built service if: an approval event body, or its delivery answer, carries a name or an amount.
 * Positive control: the delivery names the bill's id and the flow's id.
 */
import { expect } from "vitest";
import { noticeSink } from "../../../../../src/areas/developer/adapters/notice-sink.js";
import { approveV1, call, done, hr, idsOf, objects, SEED, signInCamille, signInMarc } from "../kit.js";

const ADDRESS = "https://hooks.erp-example.be/tramp";
const LEAKS = ["Delvaux", "DT-2026-118", "1633", "1,633", "163346", "Centre Aurore", "Camille", "Marc"];

hr("HR-APR-18", "approvals.md", "A webhook leaks a client's or supplier's name", ["createDevApp", "createWebhook", "verifyWebhook", "listDeliveries"], async (rig) => {
  const marc = await signInMarc(rig);
  const camille = await signInCamille(rig);
  // A session call names its app (developer-platform.md: a webhook belongs to an app).
  const app = await call(rig, marc, "createDevApp", { body: { name: "ERP link", reach: "organisation", grantTypes: ["client_credentials"], scopes: ["bills:read", "webhooks:write"], termsAccepted: true } });
  done(app, "createDevApp", "Marc makes the ERP link app");
  const appId = String(objects(app.body, (o) => typeof o.id === "string" && o.id.startsWith("dap_"))[0]?.id ?? "");
  const before = noticeSink.to(ADDRESS).length;
  const hook = await call(rig, marc, "createWebhook", { body: { appId, endpointUrl: ADDRESS, eventTypes: ["approval.approved", "approval.step_advanced"] } });
  done(hook, "createWebhook", "Marc adds a webhook");
  const webhookId = String(objects(hook.body, (o) => typeof o.id === "string" && o.id.startsWith("whk_"))[0]?.id ?? "");
  const posted = noticeSink.to(ADDRESS).slice(before);
  expect(posted.length, "tramp posted the challenge to the address (in the rig's sink)").toBe(1);
  const challenge = (JSON.parse(posted[0]?.rawBody ?? "{}") as { object?: { challenge?: string } }).object?.challenge;
  done(await call(rig, marc, "verifyWebhook", { params: { webhookId }, body: { challenge } }), "verifyWebhook", "the ERP sends the challenge back");
  done(await approveV1(rig, camille, SEED.bill.delvaux), "approveBill", "Camille approves step 1 of DT-2026-118");
  done(await approveV1(rig, marc, SEED.bill.delvaux), "approveBill", "Marc approves step 2: the flow is approved");
  const deliveries = await call(rig, marc, "listDeliveries", { params: { webhookId } });
  done(deliveries, "listDeliveries", "Marc lists the deliveries");
  const bodies = noticeSink.to(ADDRESS).slice(before + 1).map((s) => s.rawBody).join("\n");
  expect(deliveries.text, "control: a delivery names the bill's id").toContain(SEED.bill.delvaux);
  expect(deliveries.text, "an approval.approved delivery exists").toContain("approval.approved");
  expect(bodies, "control: the posted body names the bill's id").toContain(SEED.bill.delvaux);
  for (const leak of LEAKS) {
    expect(deliveries.text.toLowerCase(), `no name or amount in the delivery log, any case: ${leak}`).not.toContain(leak.toLowerCase());
    expect(bodies.toLowerCase(), `no name or amount in the posted body, any case: ${leak}`).not.toContain(leak.toLowerCase());
  }
  expect(idsOf(deliveries.body, "approval_flow").length, "the flow id is carried").toBeGreaterThan(0);
});
