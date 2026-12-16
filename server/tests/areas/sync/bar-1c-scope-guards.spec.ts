import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  COBALT, LUMEN, ORG, PER, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, callOp, firstMovementOf, laneId, movementsOf, people, runAreaJobs, seedCoding, seedOdooConnection, seedStore, seedSyncItem,
  seedSyncSetting, seedV2,
} from "../../high-risk/v2/books/kit.js";
import type { Rig, SignedIn } from "../../high-risk/v2/books/kit.js";
import type { FakeAccountingPort } from "../../../src/adapters/accounting/fake.js";
import { devKey, expectCode, fingerprint, giveRoles, twoOrganisations } from "./bar-kit.js";
import type { Org } from "./bar-kit.js";
import { syncRig } from "./setup.js";

// BAR 1, scope, round 3 (plan-v2/review-svc-sync-tests.md verdict 1): a person who HOLDS the sync right but not the
// company; the three guards "a connection of another organisation is never used"; the ten interface routes.
let rig: Rig;
let software: FakeAccountingPort;
let a: Org;
let b: Org;
let marc: SignedIn;
let sofia: SignedIn;
let lumenItem: string;
beforeAll(async () => {
  ({ rig, software } = await syncRig("bar1c"));
  ({ a, b } = await twoOrganisations(rig));
  ({ marc, sofia } = await people(rig));
  // Sofia: employee, with the bookkeeper add-on on Lumen only (security-roles.md): she holds sync_accounting there.
  await giveRoles(rig, marc, PER.sofia, "employee", { key: "bookkeeper", entityIds: [LUMEN] });
  const conL = seedOdooConnection(rig, 3, LUMEN, "2");
  lumenItem = seedSyncItem(rig, { n: 3, subjectId: firstMovementOf(rig, LUMEN), connectionId: conL, state: "failed", cents: 4500 });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

const pushesTo = async (con: string) => (await software.recorded()).filter((c) => c.call === "pushEntry" && c.connectionId === con).length;

describe("BAR-1c scope: the right without the company, and another organisation's connection", () => {
  it("BAR-1c1 a bookkeeper of Lumen naming an Aurore item in the body gets 404 not_found (markSynced, startSyncRun), nothing written", { timeout: TEST_TIMEOUT_MS }, async () => {
    for (const [op, body] of [["markSynced", { itemIds: [a.item], reason: "booked" }], ["startSyncRun", { itemIds: [a.item] }]] as const) {
      const before = fingerprint(rig);
      expectCode(await callOp(rig, op, { who: sofia, body }), 404, "not_found", `${op} by the Lumen bookkeeper with an Aurore item`);
      expect(fingerprint(rig), `${op}: nothing written`).toBe(before);
    }
    expect((await callOp(rig, "markSynced", { who: sofia, body: { itemIds: [lumenItem], reason: "booked" } })).status, "control: she marks her own company's item").toBe(200);
  });

  it("BAR-1c2 a connection whose organisation is not its company's is never used: Sync all answers invalid, nothing is pushed", { timeout: TEST_TIMEOUT_MS }, async () => {
    const stray = laneId("con", 71);
    seedStore(rig, "connection", { id: stray, organisationId: b.org, entityId: COBALT, kind: "accounting", provider: "odoo", state: "linked", accessEndsOn: null, lastReadAt: null, label: "stray", remoteCompanyId: "1", baseUrl: "http://127.0.0.1:9/x", isActive: true });
    const before = fingerprint(rig);
    expectCode(await callOp(rig, "startSyncRun", { who: marc, body: { entityIds: [COBALT] } }), 400, "invalid", "Cobalt's only link belongs to organisation B");
    expect(fingerprint(rig), "no run written").toBe(before);
    expect(await pushesTo(stray), "nothing pushed to it").toBe(0);
  });

  it("BAR-1c3 a run of organisation A naming organisation B's connection pushes nothing to it", { timeout: TEST_TIMEOUT_MS }, async () => {
    const [mv] = movementsOf(rig, COBALT, 1);
    seedCoding(rig, { n: 73, entityId: COBALT, subjectId: mv!, state: "ready" });
    seedSyncSetting(rig, 73, COBALT, "bank_movement", false);
    seedV2(rig, "sync_run", { id: laneId("syr", 73), organisationId: ORG, connectionId: b.connection, entityIds: [COBALT], trigger: "button", startedBy: PER.marc, startedAt: "2026-11-17T09:00:00+01:00", finishedAt: null, syncedCount: 0, failedCount: 0, skippedCount: 0 });
    await runAreaJobs(rig, "sync", { today: "2026-11-17", now: "2026-11-17T10:00:00+01:00" });
    expect(await pushesTo(b.connection), "no Cobalt payment reached organisation B's software").toBe(0);
    expect(rig.sql(`SELECT count(*) FROM sync_item WHERE connection_id = '${b.connection}' AND subject_id = '${mv}'`)[0]?.[0], "no item on B's connection").toBe("0");
  });

  it("BAR-1c4 retrying an item that names organisation B's connection answers invalid, nothing written", { timeout: TEST_TIMEOUT_MS }, async () => {
    const odd = seedSyncItem(rig, { n: 74, entityId: "ent_aurore01", subjectId: movementsOf(rig, "ent_aurore01", 1)[0]!, connectionId: b.connection, state: "failed", cents: 100 });
    const before = fingerprint(rig);
    expectCode(await callOp(rig, "retrySyncItem", { who: marc, params: { itemId: odd } }), 400, "invalid", "a retry on B's connection");
    expect(fingerprint(rig), "nothing written").toBe(before);
  });

  it("BAR-1c5 the ten interface routes refuse organisation B's ids to organisation A's token (404, nothing written); B's rows never listed", { timeout: TEST_TIMEOUT_MS * 2 }, async () => {
    const key = await devKey(rig, marc, ["accounting:read", "accounting:write"]);
    const iface = laneId("con", 75);
    seedStore(rig, "connection", { id: iface, organisationId: b.org, entityId: b.entity, kind: "accounting", provider: "interface", state: "linked", accessEndsOn: null, lastReadAt: null, label: "B program", remoteCompanyId: null, baseUrl: null, isActive: false });
    seedV2(rig, "field_option", { id: laneId("afo", 75), organisationId: b.org, fieldId: b.field, code: "B1", name: "B account", description: null, visible: true, externalRef: "interface:B-1", entityIds: [] });
    const refused: Array<[string, { params?: Record<string, string>; body?: unknown }]> = [
      ["registerInterfaceConnection", { body: { entityId: b.entity, name: "mine now", active: true } }],
      ["updateInterfaceConnection", { params: { connectionId: iface }, body: { settings: { syncButtons: true } } }],
      ["markReadyToMigrate", { params: { connectionId: iface } }],
      ["updateList", { params: { list: "accounts", remoteId: "B-1" }, body: { visibility: "hidden" } }],
      ["deleteList", { params: { list: "accounts", remoteId: "B-1" } }],
      ["reportSyncResults", { body: { idempotencyKey: "r3-b", successes: [{ id: b.item, remoteId: "x,1", remoteLink: null }], failures: [] } }],
      ["reportUnsyncs", { body: { ids: [b.item] } }],
    ];
    for (const [op, c] of refused) {
      const before = fingerprint(rig);
      expectCode(await callOp(rig, op, { who: key, ...c }), 404, "not_found", `${op} with B's id`);
      expect(fingerprint(rig), `${op}: nothing written`).toBe(before);
    }
    const bOption = () => rig.sql(`SELECT name, visible::text FROM field_option WHERE id = '${laneId("afo", 75)}'`)[0];
    expect((await callOp(rig, "uploadAccountingList", { who: key, params: { list: "accounts" }, body: { items: [{ remoteId: "B-1", code: "A1", name: "A account" }] } })).status, "A uploads its own list").toBe(201);
    expect(bOption(), "B's option of the same software id is untouched").toEqual(["B account", "true"]);
    const listed = await callOp(rig, "listAccountingList", { who: key, params: { list: "accounts" } });
    expect(listed.status).toBe(200);
    expect(JSON.stringify(listed.body), "B's option is not listed to A").not.toContain("B account");
    const ready = await callOp(rig, "listReadyItems", { who: key });
    expect(ready.status).toBe(200);
    expect(JSON.stringify(ready.body), "no B row is ready for A").not.toContain(b.entity);
  });
});
