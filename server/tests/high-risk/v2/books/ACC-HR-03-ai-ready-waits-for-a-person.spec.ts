// Protects docs/spec/accounting-coding.md section 9, row 3: "An entry is booked with no person and no customer rule".
/**
 * Row (area file): A line readied by the AI with "AI may mark ready" on is sent by the nightly job; must wait for a
 * person's Sync all. Rule A6: a line readied by the AI is never synced by a scheduled job; a person's Sync all sends it.
 * Fails first on: the stub service (updateAccountingSettings, startSyncRun answer 501 not_built).
 * Fails on the built service if: the nightly run queues or syncs a line whose ready_by_kind is `ai`.
 * Positive controls: the same nightly run DOES send a person-readied line of the same entity; Marc's Sync all then
 * sends the AI-readied line.
 */
import { expect } from "vitest";
import { AURORE, MV_GARAGE, NIGHT_RUN, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, eur, expectBuilt, expectStatus, movementsOf, people, runAreaJobs, seedCoding, seedLedgerField, seedOdooConnection, seedSyncSetting, syncItemsOf, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["updateAccountingSettings", "startSyncRun"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("acc03");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

const SENT = ["queued", "synced", "exported"];

gate.it("TESTS-MONEY-BOOKS-003 ACC-HR-03 the nightly run never books a line the AI marked ready; a person's Sync all does", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["updateAccountingSettings", "startSyncRun"]);
  seedLedgerField(rig);
  seedOdooConnection(rig, 1, AURORE, "1");
  seedSyncSetting(rig, 1, AURORE, "bank_movement", true);
  const [personMv] = movementsOf(rig, AURORE, 1, [MV_GARAGE]);
  seedCoding(rig, { n: 1, entityId: AURORE, subjectId: MV_GARAGE, state: "ready", readyByKind: "ai", valueSource: "ai", confidence: 96 });
  seedCoding(rig, { n: 2, entityId: AURORE, subjectId: personMv!, state: "ready", readyByKind: "person" });
  const { marc } = await people(rig);
  expectStatus(
    await callOp(rig, "updateAccountingSettings", { who: marc, params: { entityId: AURORE }, body: { aiMode: "all", aiMayMarkReady: true, materialityThreshold: eur(500000) } }),
    200,
    "Marc switches on 'AI may mark ready' under a threshold",
  );

  await runAreaJobs(rig, "sync", NIGHT_RUN);
  expect(syncItemsOf(rig, personMv!).filter((s) => SENT.includes(s.state)).length, "control: the nightly run sends the person-readied line").toBeGreaterThan(0);
  expect(syncItemsOf(rig, MV_GARAGE).filter((s) => SENT.includes(s.state)), "the AI-readied line must not be sent by the nightly run").toEqual([]);

  expectStatus(await callOp(rig, "startSyncRun", { who: marc, body: { entityIds: [AURORE] } }), 201, "Marc taps Sync all");
  await runAreaJobs(rig, "sync", { today: "2026-11-18", now: "2026-11-18T09:00:00+01:00" });
  expect(syncItemsOf(rig, MV_GARAGE).filter((s) => SENT.includes(s.state)).length, "a person's Sync all sends the AI-readied line").toBeGreaterThan(0);
});
