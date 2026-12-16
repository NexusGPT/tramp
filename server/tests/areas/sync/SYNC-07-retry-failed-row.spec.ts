import { afterAll, beforeAll, expect, it } from "vitest";
import {
  AF_LEDGER, COBALT, COBALT_IBAN, OPT, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, callOp, expectStatus, laneId, people, runAreaJobs, seedCoding, seedLedgerField, seedMovement, seedOdooConnection,
  seedSyncSetting, syncItemsOf,
} from "../../high-risk/v2/books/kit.js";
import type { Rig } from "../../high-risk/v2/books/kit.js";
import type { FakeAccountingPort } from "../../../src/adapters/accounting/fake.js";
import { expectCode } from "./bar-kit.js";
import { syncRig } from "./setup.js";

// docs/spec/accounting-sync.md section 3, SYNC-07 (P1). Check that can fail: "After fixing the archived account, Sync
// turns the row synced and the Failed count drops by 1".
let rig: Rig;
let software: FakeAccountingPort;
beforeAll(async () => {
  ({ rig, software } = await syncRig("p107"));
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

const failedCount = async (who: { token: string; personId: string; me: unknown }) => {
  const a = await callOp(rig, "listSyncItems", { who: who as never, query: { entityId: COBALT, state: "failed" } });
  expectStatus(a, 200, "the Failed tab");
  return (a.body as { items: unknown[] }).items.length;
};

it("SYNC-07 after fixing the archived account, Sync turns the row synced and the Failed count drops by 1", { timeout: TEST_TIMEOUT_MS }, async () => {
  seedLedgerField(rig);
  const con = seedOdooConnection(rig, 1, COBALT, "1");
  seedSyncSetting(rig, 1, COBALT, "bank_movement", true);
  await software.archiveAccount(con, "6123", true);
  const first = seedMovement(rig, { n: 31, entityId: COBALT, iban: COBALT_IBAN, date: "2026-11-12", cents: 4500, counterparty: "Prolinea" });
  const second = seedMovement(rig, { n: 32, entityId: COBALT, iban: COBALT_IBAN, date: "2026-11-13", cents: 5200, counterparty: "Oriana" });
  seedCoding(rig, { n: 1, entityId: COBALT, subjectId: first, state: "ready", option: OPT.o6123 });
  seedCoding(rig, { n: 2, entityId: COBALT, subjectId: second, state: "ready", option: OPT.o6123 });
  const { marc } = await people(rig);
  expectStatus(await callOp(rig, "startSyncRun", { who: marc, body: { entityIds: [COBALT] } }), 201, "Sync all");
  await runAreaJobs(rig, "sync", { today: "2026-11-17", now: "2026-11-17T10:00:00+01:00" });
  expect(await failedCount(marc), "control: both rows failed on the archived account").toBe(2);
  const item = syncItemsOf(rig, first)[0]!;

  const early = await callOp(rig, "retrySyncItem", { who: marc, params: { itemId: item.id } });
  expectStatus(early, 200, "a retry before the fix answers the item");
  expect((early.body as { state: string }).state, "still failed: the account is still archived").toBe("failed");

  // Marc fixes the coding: the line goes to 6120 (the coding area's own request is another part's; the stored value is the same)
  rig.sql(`UPDATE coding_value SET option_id = '${OPT.o6120}' WHERE coding_id = '${laneId("cod", 1)}' AND field_id = '${AF_LEDGER}'`);
  const retried = await callOp(rig, "retrySyncItem", { who: marc, params: { itemId: item.id } });
  expectStatus(retried, 200, "Marc taps Sync on the fixed row");
  expect((retried.body as { state: string }).state, "the row is synced").toBe("synced");
  expect(await failedCount(marc), "the Failed count drops by 1").toBe(1);
  expect(syncItemsOf(rig, second)[0]!.state, "only that row was retried").toBe("failed");
  expect((await software.syncEntries()).map((e) => e.reference), "one entry, the fixed row's (Cobalt has no seeded coding)").toEqual([`tramp ${first}`]);

  const again = await callOp(rig, "retrySyncItem", { who: marc, params: { itemId: item.id } });
  expectCode(again, 409, "conflict", "a synced row cannot be retried");
  // The software takes 6123 again: a nightly run that retried the other failed row would now sync it.
  await software.archiveAccount(con, "6123", false);
  await runAreaJobs(rig, "sync", { today: "2026-11-18", now: "2026-11-18T00:00:00+01:00" });
  expect(syncItemsOf(rig, second)[0]!.state, "a failed item is retried only by a person: the nightly run leaves it").toBe("failed");
});
