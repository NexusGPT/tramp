// Protects docs/spec/accounting-sync.md section 9, row 1: "A subject booked twice in the books".
/**
 * Row (area file): The Odoo connector creates the Garage Nordique entry (€1,731.40), the service stops before writing
 * `synced`; the next run must find the entry by its tramp reference and not create a second one: Odoo holds 1 entry,
 * not 2. Rule: "A synced item is never sent twice" (sync_item unique key).
 * Fails first on: the stub service (startSyncRun, listSyncItems answer 501 not_built).
 * Fails on the built service if: a retry pushes again without first looking the entry up by its tramp reference.
 * Positive control: after the second run the sync item is `synced` with the software's id: the run did run.
 * Reads and drives: the accounting port's fake (entries(), crashAfterNextPush()): a handback until it exposes them.
 */
import { expect } from "vitest";
import { AURORE, MV_GARAGE, holdOtherReadyCodings, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, expectBuilt, expectStatus, people, portDo, portLog, runAreaJobs, seedCoding, seedLedgerField, seedOdooConnection, seedSyncSetting, syncItemsOf, textOf, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["startSyncRun", "listSyncItems"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("sync01");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-021 SYNC-HR-01 a run that stopped after the software wrote never books the same payment twice", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["startSyncRun", "listSyncItems"]);
  seedLedgerField(rig);
  seedOdooConnection(rig, 1, AURORE, "1");
  seedSyncSetting(rig, 1, AURORE, "bank_movement", false);
  seedCoding(rig, { n: 1, entityId: AURORE, subjectId: MV_GARAGE, state: "ready" });
  holdOtherReadyCodings(rig, AURORE, [MV_GARAGE]); // seed v2's ready payments of Aurore would be pushed first and take the stop
  const { marc } = await people(rig);
  const garageEntries = async () => (await portLog<Record<string, unknown>>(rig, "accounting", "entries")).filter((e) => textOf(e).includes(MV_GARAGE) || syncItemsOf(rig, MV_GARAGE).some((s) => textOf(e).includes(s.id)));

  await portDo(rig, "accounting", "crashAfterNextPush");
  expectStatus(await callOp(rig, "startSyncRun", { who: marc, body: { entityIds: [AURORE] } }), 201, "Marc taps Sync all");
  try {
    await runAreaJobs(rig, "sync", { today: "2026-11-17", now: "2026-11-17T10:00:00+01:00" });
  } catch (stop) {
    console.log(`first run stopped as planned: ${String(stop)}`);
  }
  expect((await garageEntries()).length, "the software wrote the entry before the stop").toBe(1);
  expect(syncItemsOf(rig, MV_GARAGE).filter((s) => s.state === "synced"), "the service did not record synced").toEqual([]);

  expectStatus(await callOp(rig, "startSyncRun", { who: marc, body: { entityIds: [AURORE] } }), 201, "the next run");
  await runAreaJobs(rig, "sync", { today: "2026-11-17", now: "2026-11-17T10:30:00+01:00" });
  expect(syncItemsOf(rig, MV_GARAGE).filter((s) => s.state === "synced").length, "control: the next run linked the entry and recorded synced").toBe(1);
  const entries = await garageEntries();
  expect(entries.length, "Odoo holds 1 entry for Garage Nordique, not 2").toBe(1);
});
