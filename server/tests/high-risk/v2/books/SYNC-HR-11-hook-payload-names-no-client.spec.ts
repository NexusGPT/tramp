// Protects docs/spec/accounting-sync.md section 9, row 11: "A client's name leaks in an outgoing hook".
/**
 * Row (area file): the notice of a synced Garage Nordique payment must not contain "Garage Nordique" (payloads carry ids
 * only). The notice is a developer webhook (developer-platform.md 7.2: `accounting.synced`, owner accounting-sync.md);
 * DEV-26: "every notice comes from one event log write", so the sync writes the event log row `accounting.synced` for
 * each synced item, and the developer area turns it into the notice. Kept by the sync area.
 * The subscription is made as svc-developer requires: its app first (createDevApp, reach organisation), an outside
 * address (an inside one is refused), a type of 7.2. Nothing leaves the build: TRAMP_WEBHOOK_LIVE is unset.
 * Waits on: svc-developer's notice job (event log row → notice → delivery); until it exists the control below is red
 * and names it. Fails on the built service if: the stored notice carries the counterparty or a supplier's name.
 * Positive control: a delivery of accounting.synced exists, and its notice names the sync item by id.
 */
import { expect } from "vitest";
import {
  AURORE, MV_GARAGE, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksGate, booksRig, callOp, expectBuilt, expectStatus, lit, people, runAreaJobs, seedCoding, seedLedgerField, seedOdooConnection,
  seedSyncSetting, syncItemsOf,
} from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["startSyncRun", "createDevApp", "createWebhook", "listDeliveries"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("sync11");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-031 SYNC-HR-11 the accounting.synced notice of a Garage Nordique payment never names Garage Nordique", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["startSyncRun", "createDevApp", "createWebhook", "listDeliveries"]);
  seedLedgerField(rig);
  seedOdooConnection(rig, 1, AURORE, "1");
  seedSyncSetting(rig, 1, AURORE, "bank_movement", false);
  seedCoding(rig, { n: 1, entityId: AURORE, subjectId: MV_GARAGE, state: "ready" });
  const { marc } = await people(rig);
  const app = await callOp(rig, "createDevApp", {
    who: marc,
    body: { name: "Books notices", reach: "organisation", grantTypes: ["client_credentials"], scopes: ["accounting:read"], redirectUris: [], termsAccepted: true },
  });
  expectStatus(app, 201, "Marc makes the app first");
  const appId = (app.body as { id: string }).id;
  const hook = await callOp(rig, "createWebhook", { who: marc, body: { appId, endpointUrl: "https://hooks.example.test/tramp", eventTypes: ["accounting.synced"], extraHeaders: {} } });
  expectStatus(hook, 201, "Marc subscribes the app to accounting.synced");
  const webhookId = (hook.body as { id: string }).id;

  expectStatus(await callOp(rig, "startSyncRun", { who: marc, body: { entityIds: [AURORE] } }), 201, "Marc taps Sync all");
  await runAreaJobs(rig, "sync", { today: "2026-11-17", now: "2026-11-17T10:00:00+01:00" });
  const item = syncItemsOf(rig, MV_GARAGE).find((s) => s.state === "synced");
  expect(item, "control: the Garage payment is synced").toBeDefined();
  expect(rig.sql(`SELECT count(*) FROM event_log WHERE action = 'accounting.synced' AND record_id = ${lit(item!.id)}`)[0]?.[0], "control: the sync wrote its event log row").toBe("1");
  await runAreaJobs(rig, "developer", { today: "2026-11-17", now: "2026-11-17T10:05:00+01:00" }).catch((e) => console.log(`waits on svc-developer: ${String(e)}`));

  const deliveries = await callOp(rig, "listDeliveries", { who: marc, params: { webhookId } });
  expectStatus(deliveries, 200, "Marc lists the deliveries");
  const eventIds = (deliveries.body as { items: Array<{ eventId: string }> }).items.map((d) => d.eventId);
  // The demo seed holds other ready payments of Aurore: each synced one gives its own notice; the Garage one is found by its item id.
  const notices = eventIds.map((id) => rig.sql(`SELECT type, object::text FROM webhook_event WHERE id = ${lit(id)}`)[0] ?? []);
  const garage = notices.filter(([, object]) => object?.includes(item!.id));
  expect(garage.length, "control (waits on svc-developer's notice job): the synced Garage payment was delivered once").toBe(1);
  expect(garage[0]![0], "control: it is the accounting.synced notice").toBe("accounting.synced");
  for (const [, object] of notices) expect(object!.toLowerCase(), "no notice names the client").not.toContain("garage nordique");
});
