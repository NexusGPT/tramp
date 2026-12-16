// Protects docs/spec/accounting-sync.md section 9, row 14: "Mark unsynced opens a double booking".
/**
 * Row (area file): Mark unsynced on an entry the software still holds must answer `conflict`.
 * Fails first on: the stub service (startSyncRun, markUnsynced answer 501 not_built).
 * Fails on the built service if: Mark unsynced flips the item without reading the entry back from the software.
 * Positive control: once the entry is deleted in the software, Mark unsynced answers 200.
 * Drives: the accounting port's fake (deleteEntry): a handback until it exposes it.
 */
import { expect } from "vitest";
import { AURORE, MV_GARAGE, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, errorCode, expectBuilt, expectStatus, people, portDo, runAreaJobs, seedCoding, seedLedgerField, seedOdooConnection, seedSyncSetting, syncItemsOf, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["startSyncRun", "markUnsynced"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("sync14");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-034 SYNC-HR-14 Mark unsynced answers conflict while Odoo still holds the entry", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["startSyncRun", "markUnsynced"]);
  seedLedgerField(rig);
  seedOdooConnection(rig, 1, AURORE, "1");
  seedSyncSetting(rig, 1, AURORE, "bank_movement", false);
  seedCoding(rig, { n: 1, entityId: AURORE, subjectId: MV_GARAGE, state: "ready" });
  const { marc } = await people(rig);
  expectStatus(await callOp(rig, "startSyncRun", { who: marc, body: { entityIds: [AURORE] } }), 201, "Marc taps Sync all");
  await runAreaJobs(rig, "sync", { today: "2026-11-17", now: "2026-11-17T10:00:00+01:00" });
  const item = syncItemsOf(rig, MV_GARAGE).find((s) => s.state === "synced");
  expect(item, "control: the entry was booked").toBeDefined();

  const a = await callOp(rig, "markUnsynced", { who: marc, params: { itemId: item!.id } });
  expect(a.status, `Mark unsynced must refuse with 409, answered ${a.status} ${a.text.slice(0, 200)}`).toBe(409);
  expect(errorCode(a), "conflict").toBe("conflict");
  expect(syncItemsOf(rig, MV_GARAGE).find((s) => s.id === item!.id)?.state, "the item stays synced").toBe("synced");

  const remoteId = rig.sql(`SELECT remote_id FROM sync_item WHERE id = '${item!.id}'`)[0]?.[0];
  await portDo(rig, "accounting", "deleteEntry", remoteId);
  expectStatus(await callOp(rig, "markUnsynced", { who: marc, params: { itemId: item!.id } }), 200, "control: once Odoo no longer holds it");
});
