import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { COBALT, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, callOp, expectStatus, movementsOf, people, runAreaJobs, seedCoding, seedLedgerField, seedOdooConnection, seedSyncSetting, syncItemsOf } from "../../high-risk/v2/books/kit.js";
import type { Rig } from "../../high-risk/v2/books/kit.js";
import { areaPort, registerAreaPort } from "../../../src/ports/v2/index.js";
import { syncRig } from "./setup.js";

// BAR 6 and SYNC-HR-11's half that is this part's (CORE-SEAMS-V2 "Developer notices are sent through one port"): after
// an item's synced state is committed, the sync emits accounting.synced through AreaPorts.webhooks.emit, ONCE per item,
// with ids only (never a name or an amount). svc-developer owns the port; the test
// registers a recorder in its place (registerAreaPort standIn), so the emit is read, never a delivery.
type Emitted = { organisationId: string; entityId: string | null; type: string; object: Record<string, string>; eventLogId: string | null; itemStateAtEmit: string };
const emitted: Emitted[] = [];
let rig: Rig;
let ownRecorder = false;
let release: () => void = () => undefined;
const recorder = {
  emit: async (n: Omit<Emitted, "itemStateAtEmit">) => void emitted.push({ ...n, itemStateAtEmit: rig.sql(`SELECT state FROM sync_item WHERE id = '${n.object.syncItemId}'`)[0]?.[0] ?? "none" }),
};
beforeAll(async () => {
  ({ rig } = await syncRig("bar6b"));
  // svc-developer's real port delivers to subscriptions: the recorder stands in for it, so the emit is read, never sent
  release = registerAreaPort("webhooks", recorder, { standIn: true });
  ownRecorder = areaPort("webhooks") === recorder;
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  release();
  await rig?.close();
}, RIG_TIMEOUT_MS);

describe("BAR-6b the sync's developer notice", () => {
  it("BAR-6b a synced payment emits accounting.synced once, after its commit, naming ids only", { timeout: TEST_TIMEOUT_MS }, async () => {
    expect(ownRecorder, "the recorder stands in for the webhooks port").toBe(true);
    seedLedgerField(rig);
    seedOdooConnection(rig, 1, COBALT, "3");
    seedSyncSetting(rig, 1, COBALT, "bank_movement", false);
    const [mv] = movementsOf(rig, COBALT, 1);
    seedCoding(rig, { n: 1, entityId: COBALT, subjectId: mv!, state: "ready" });
    const { marc } = await people(rig);
    expectStatus(await callOp(rig, "startSyncRun", { who: marc, body: { entityIds: [COBALT] } }), 201, "Sync all");
    await runAreaJobs(rig, "sync", { today: "2026-11-17", now: "2026-11-17T10:00:00+01:00" });
    const item = syncItemsOf(rig, mv!).find((s) => s.state === "synced")!;
    const mine = emitted.filter((e) => e.object.syncItemId === item.id);
    expect(mine.map((e) => [e.type, e.entityId, e.itemStateAtEmit]), "once, typed, the item already committed as synced").toEqual([["accounting.synced", COBALT, "synced"]]);
    expect(mine[0]!.object, "ids only").toEqual({ syncItemId: item.id, subjectType: "bank_movement", subjectId: mv!, connectionId: item.connectionId });
    expect(rig.sql(`SELECT action FROM event_log WHERE id = '${mine[0]!.eventLogId}'`)[0]?.[0], "it names its event log row").toBe("accounting.synced");
    const counterparty = rig.sql(`SELECT counterparty FROM movement WHERE id = '${mv}'`)[0]![0]!;
    expect(JSON.stringify(mine[0]), "no name of the counterparty").not.toContain(counterparty);
  });
});
