import { afterAll, beforeAll, expect, it } from "vitest";
import {
  COBALT, COBALT_IBAN, ORG, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, callOp, expectStatus, laneId, people, runAreaJobs, seedCoding, seedLedgerField, seedMovement, seedOdooConnection,
  seedStore, seedSyncSetting, syncItemsOf, textOf,
} from "../../high-risk/v2/books/kit.js";
import type { Rig } from "../../high-risk/v2/books/kit.js";
import type { FakeAccountingPort } from "../../../src/adapters/accounting/fake.js";
import { syncRig } from "./setup.js";

// docs/spec/accounting-sync.md section 3, SYNC-02 (P1). Check that can fail: "With no card clearing account set for
// Lumen, Sync all skips Lumen's card payments with 'Set the card account'". Run on Cobalt: the demo seed gives Lumen a
// card account setting of its own (seed v2), and Cobalt none.
const CARD_IBAN = "BE55 0000 0000 4411";
let rig: Rig;
let software: FakeAccountingPort;
beforeAll(async () => {
  ({ rig, software } = await syncRig("p102"));
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

it("SYNC-02 with no card account set for Lumen, Sync all skips Lumen's card payments with 'Set the card account'", { timeout: TEST_TIMEOUT_MS }, async () => {
  seedLedgerField(rig);
  seedOdooConnection(rig, 1, COBALT, "2");
  seedStore(rig, "bank_card", { id: laneId("bc", 1), organisationId: ORG, entityId: COBALT, bankAccountIban: CARD_IBAN, last4: "4411", holderPersonId: null, programId: null, firstSeenOn: null, lastSeenOn: null });
  const card = seedMovement(rig, { n: 21, entityId: COBALT, iban: CARD_IBAN, date: "2026-11-12", cents: 6400, counterparty: "Station Total" });
  const bank = seedMovement(rig, { n: 22, entityId: COBALT, iban: COBALT_IBAN, date: "2026-11-12", cents: 12000, counterparty: "Papeterie Ouest" });
  seedSyncSetting(rig, 1, COBALT, "card_movement", false);
  seedSyncSetting(rig, 2, COBALT, "bank_movement", false);
  seedCoding(rig, { n: 1, entityId: COBALT, subjectId: card, state: "ready" });
  seedCoding(rig, { n: 2, entityId: COBALT, subjectId: bank, state: "ready" });
  const { marc } = await people(rig);

  const run = await callOp(rig, "startSyncRun", { who: marc, body: { entityIds: [COBALT] } });
  expectStatus(run, 201, "Marc taps Sync all for Lumen");
  await runAreaJobs(rig, "sync", { today: "2026-11-17", now: "2026-11-17T10:00:00+01:00" });

  const skipped = syncItemsOf(rig, card);
  expect(skipped.map((s) => s.state), "the card payment is skipped").toEqual(["skipped"]);
  const reason = rig.sql(`SELECT error_message FROM sync_item WHERE id = '${skipped[0]!.id}'`)[0]?.[0];
  expect(reason, "with the reason the screen shows").toBe("Set the card account");
  expect(syncItemsOf(rig, bank).map((s) => s.state), "control: Lumen's bank payment synced in the same run").toEqual(["synced"]);
  const entries = await software.syncEntries();
  expect(entries.filter((e) => textOf(e).includes(card)), "nothing of the card payment reached the software").toEqual([]);

  const summary = await callOp(rig, "getSyncRun", { who: marc, params: { runId: (run.body as { id: string }).id } });
  expectStatus(summary, 200, "Marc opens the run's summary");
  expect(summary.body, "1 synced, 1 skipped").toMatchObject({ syncedCount: 1, failedCount: 0, skippedCount: 1, done: true });
});
