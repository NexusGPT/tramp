import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  AURORE, AURORE_IBAN, COBALT, COBALT_IBAN, OPT, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, callOp, countOf, laneId, people, runAreaJobs, seedCoding, seedLedgerField, seedMovement, seedOdooConnection,
  seedSyncSetting, syncItemsOf,
} from "../../high-risk/v2/books/kit.js";
import type { Rig, SignedIn } from "../../high-risk/v2/books/kit.js";
import type { FakeAccountingPort } from "../../../src/adapters/accounting/fake.js";
import { openDatabase } from "../../../src/core/index.js";
import { connectionById } from "../../../src/areas/sync/adapters/connection-store.js";
import type { SyncRunRow } from "../../../src/areas/sync/adapters/run-store.js";
import { executeRun } from "../../../src/areas/sync/run/execute-run.js";
import { expectCode } from "./bar-kit.js";
import { seedConnection, syncRig } from "./setup.js";

// BAR 3, twice (plan-v2/batch-c-brief.md): two simultaneous identical writes (two taps, two jobs, a retry) give exactly
// one effect. accounting-sync.md section 7: "A synced item is never sent twice".
let rig: Rig;
let software: FakeAccountingPort;
let marc: SignedIn;
const statuses = (as: Array<{ status: number }>) => as.map((a) => a.status).sort((x, y) => x - y);
const NOON = { today: "2026-11-17", now: "2026-11-17T12:00:00+01:00" };
beforeAll(async () => {
  ({ rig, software } = await syncRig("bar3"));
  seedLedgerField(rig);
  ({ marc } = await people(rig));
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

describe("BAR-3 twice", () => {
  it("BAR-3a two taps on Sync all start ONE run (201 and 409); two jobs at once push each payment ONCE", { timeout: TEST_TIMEOUT_MS }, async () => {
    seedOdooConnection(rig, 1, AURORE, "1");
    seedSyncSetting(rig, 1, AURORE, "bank_movement", false);
    const mvs = [0, 1, 2].map((i) => seedMovement(rig, { n: 300 + i, entityId: AURORE, iban: AURORE_IBAN, date: "2026-11-12", cents: 1000 + i, counterparty: `Twice ${i}` }));
    mvs.forEach((mv, i) => seedCoding(rig, { n: 300 + i, entityId: AURORE, subjectId: mv, state: "ready" }));
    const taps = await Promise.all([0, 1].map(() => callOp(rig, "startSyncRun", { who: marc, body: { entityIds: [AURORE] } })));
    expect(statuses(taps), "one run starts, the other tap is told one is going").toEqual([201, 409]);
    expectCode(taps.find((t) => t.status !== 201)!, 409, "conflict", "the second tap");
    expect(countOf(rig, `SELECT count(*) FROM sync_run WHERE '${AURORE}' = ANY(entity_ids)`), "one run").toBe(1);
    await Promise.all([runAreaJobs(rig, "sync", NOON), runAreaJobs(rig, "sync", NOON)]);
    for (const mv of mvs) expect((await software.syncEntries()).filter((e) => e.reference === `tramp ${mv}`).length, `${mv} in the books once`).toBe(1);
  });

  it("BAR-3b two retries of one failed row at once push it once; two 'Mark as synced' of one row mark it once", { timeout: TEST_TIMEOUT_MS }, async () => {
    const con = seedOdooConnection(rig, 2, COBALT, "3");
    seedSyncSetting(rig, 2, COBALT, "bank_movement", false);
    await software.archiveAccount(con, "6123", true);
    const mv = seedMovement(rig, { n: 310, entityId: COBALT, iban: COBALT_IBAN, date: "2026-11-12", cents: 777, counterparty: "Retry twice" });
    seedCoding(rig, { n: 310, entityId: COBALT, subjectId: mv, state: "ready", option: OPT.o6123 });
    const other = seedMovement(rig, { n: 311, entityId: COBALT, iban: COBALT_IBAN, date: "2026-11-12", cents: 888, counterparty: "Mark twice" });
    seedCoding(rig, { n: 311, entityId: COBALT, subjectId: other, state: "ready", option: OPT.o6123 });
    await callOp(rig, "startSyncRun", { who: marc, body: { entityIds: [COBALT] } });
    await runAreaJobs(rig, "sync", NOON);
    const [item] = syncItemsOf(rig, mv);
    expect(item?.state, "control: the row failed on the archived account").toBe("failed");
    await software.archiveAccount(con, "6123", false);
    const retries = await Promise.all([0, 1].map(() => callOp(rig, "retrySyncItem", { who: marc, params: { itemId: item!.id } })));
    // The second retry finds the first one's run going (409), or the row already synced (409); its own run, had it
    // started after the first ended, finds the row sent and pushes nothing. The effect below is what counts.
    expect(statuses(retries)[0], "one retry runs").toBe(200);
    expect([200, 409], `the other: ${retries.map((r) => r.text.slice(0, 80)).join(" / ")}`).toContain(statuses(retries)[1]);
    expect((await software.syncEntries()).filter((e) => e.reference === `tramp ${mv}`).length, "the retried row is in the books once").toBe(1);
    const otherItem = syncItemsOf(rig, other)[0]!.id;
    const marks = await Promise.all([0, 1].map(() => callOp(rig, "markSynced", { who: marc, body: { itemIds: [otherItem], reason: "booked by hand" } })));
    expect(statuses(marks), "one marks it, the other answers conflict").toEqual([200, 409]);
    expectCode(marks.find((m) => m.status !== 200)!, 409, "conflict", "the second mark");
    expect(countOf(rig, `SELECT count(*) FROM event_log WHERE action = 'markSynced' AND record_id = '${otherItem}'`), "one event row").toBe(1);
  });

  it("BAR-3c two taps on 'Export and mark as synced' export each row once; two Resets reset once", { timeout: TEST_TIMEOUT_MS }, async () => {
    const lumenFile = seedConnection(rig, { id: laneId("con", 33), entityId: "ent_lumen001", provider: "file", remoteCompanyId: null });
    const rows = [0, 1, 2].map((i) => seedMovement(rig, { n: 320 + i, entityId: "ent_lumen001", iban: "BE68 7700 0000 5530", date: "2026-11-03", cents: 2000 + i, counterparty: `Export ${i}` }));
    rows.forEach((mv, i) => seedCoding(rig, { n: 320 + i, entityId: "ent_lumen001", subjectId: mv, state: "ready" }));
    const body = { entityId: "ent_lumen001", subjectKind: "bank_movement", itemIds: null, allReady: true, layoutId: null, choice: "mark_as_synced" };
    const taps = await Promise.all([0, 1].map(() => callOp(rig, "exportItems", { who: marc, body })));
    expect(statuses(taps), "one export, the other finds nothing ready").toEqual([200, 400]);
    expectCode(taps.find((t) => t.status !== 200)!, 400, "invalid", "the second export");
    expect(countOf(rig, `SELECT count(*) FROM sync_item WHERE connection_id = '${lumenFile}' AND state = 'exported' AND subject_id IN ('${rows.join("','")}')`), "3 rows exported once").toBe(3);
    const exportId = (taps.find((t) => t.status === 200)!.body as { id: string }).id;
    const resets = await Promise.all([0, 1].map(() => callOp(rig, "resetExport", { who: marc, params: { exportId } })));
    expect(statuses(resets), "one reset, the other answers conflict").toEqual([200, 409]);
    expectCode(resets.find((r) => r.status !== 200)!, 409, "conflict", "the second reset");
  });

  it("BAR-3d a run a job listed before another worker finished it is not run again: counts and entries stay", { timeout: TEST_TIMEOUT_MS }, async () => {
    const [id, con, synced] = rig.sql(`SELECT id, connection_id, synced_count::text FROM sync_run WHERE '${AURORE}' = ANY(entity_ids) AND finished_at IS NOT NULL ORDER BY started_at LIMIT 1`)[0] ?? [];
    expect(Number(synced), "control: BAR-3a's run finished with its payments synced").toBeGreaterThan(0);
    const db = openDatabase(rig.env, (m, e) => console.error(m, e.message))!;
    try {
      const conn = (await connectionById(db.pool, con!))!;
      const listedEarlier = { id: id!, organisationId: "org_demogroup", connectionId: con!, entityIds: [AURORE], trigger: "button", startedBy: null, startedAt: null, finishedAt: null, syncedCount: 0, failedCount: 0, skippedCount: 0 } as SyncRunRow;
      const entries = (await software.syncEntries()).length;
      const answer = await executeRun({ db, port: software, files: rig.ports.files, now: NOON.now }, listedEarlier, conn);
      expect(answer, "the second worker does nothing").toBeNull();
      expect(rig.sql(`SELECT synced_count::text FROM sync_run WHERE id = '${id}'`)[0]?.[0], "the run's counts are not overwritten").toBe(synced);
      expect((await software.syncEntries()).length, "nothing pushed again").toBe(entries);
    } finally {
      await db.close();
    }
  });
});
