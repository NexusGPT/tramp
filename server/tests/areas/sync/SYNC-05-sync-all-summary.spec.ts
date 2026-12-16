import { afterAll, beforeAll, expect, it } from "vitest";
import {
  COBALT, COBALT_IBAN, OPT, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, callOp, expectStatus, people, runAreaJobs, seedCoding, seedLedgerField, seedMovement, seedOdooConnection, seedSyncSetting,
} from "../../high-risk/v2/books/kit.js";
import type { Rig } from "../../high-risk/v2/books/kit.js";
import type { FakeAccountingPort } from "../../../src/adapters/accounting/fake.js";
import { syncRig } from "./setup.js";

// docs/spec/accounting-sync.md section 3, SYNC-05 (P1). Check that can fail: "41 ready items give '40 synced, 1 failed'
// and the failed row opens".
let rig: Rig;
let software: FakeAccountingPort;
beforeAll(async () => {
  ({ rig, software } = await syncRig("p105"));
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

it("SYNC-05 Sync all over 41 ready items gives 40 synced, 1 failed, and the failed row opens with the software's message", { timeout: TEST_TIMEOUT_MS }, async () => {
  seedLedgerField(rig);
  const con = seedOdooConnection(rig, 1, COBALT, "3");
  seedSyncSetting(rig, 1, COBALT, "bank_movement", false);
  await software.archiveAccount(con, "6123", true);
  const ids: string[] = [];
  for (let i = 0; i < 41; i += 1) {
    const mv = seedMovement(rig, { n: 100 + i, entityId: COBALT, iban: COBALT_IBAN, date: "2026-11-1" + String(i % 7), cents: 1000 + i * 37, counterparty: `Fournisseur ${i}` });
    seedCoding(rig, { n: 100 + i, entityId: COBALT, subjectId: mv, state: "ready", option: i === 17 ? OPT.o6123 : OPT.o6040 });
    ids.push(mv);
  }
  const { marc } = await people(rig);

  const started = await callOp(rig, "startSyncRun", { who: marc, body: { entityIds: [COBALT] } });
  expectStatus(started, 201, "Marc taps Sync all for Cobalt");
  const runId = (started.body as { id: string }).id;
  const going = await callOp(rig, "getSyncRun", { who: marc, params: { runId } });
  expect((going.body as { done: boolean }).done, "control: the run is queued before the job").toBe(false);
  await runAreaJobs(rig, "sync", { today: "2026-11-17", now: "2026-11-17T10:00:00+01:00" });

  const summary = await callOp(rig, "getSyncRun", { who: marc, params: { runId } });
  expectStatus(summary, 200, "the summary");
  expect(summary.body, "40 synced, 1 failed").toMatchObject({ syncedCount: 40, failedCount: 1, skippedCount: 0, done: true });
  expect((await software.syncEntries()).length, "the software holds 40 entries").toBe(40);

  const failed = await callOp(rig, "listSyncItems", { who: marc, query: { entityId: COBALT, state: "failed" } });
  expectStatus(failed, 200, "Marc opens the Failed tab");
  const rows = (failed.body as { items: Array<{ subjectId: string; errorMessage: string | null }> }).items;
  expect(rows.map((r) => r.subjectId), "the failed row is the payment coded on the archived account").toEqual([ids[17]]);
  expect(rows[0]!.errorMessage, "the row shows the software's message").toBe("The account 6123 is archived");
});
