// Protects docs/spec/accounting-sync.md section 9, row 9: "An entry booked without review".
/**
 * Row (area file): A movement whose coding is `to_review` must stay out of Sync all and out of the nightly run.
 * Rule: "Only ready items sync."
 * Fails first on: the stub service (startSyncRun answers 501 not_built).
 * Fails on the built service if: Sync all or the nightly run select by entity and date, not by coding state.
 * Positive control: a `ready` line of the same entity is sent by both.
 */
import { expect } from "vitest";
import { AURORE, MV_GARAGE, NIGHT_RUN, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, expectBuilt, expectStatus, movementsOf, people, portLog, runAreaJobs, seedCoding, seedLedgerField, seedOdooConnection, seedSyncSetting, syncItemsOf, textOf, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["startSyncRun"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("sync09");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

const SENT = ["queued", "synced", "exported"];

gate.it("TESTS-MONEY-BOOKS-029 SYNC-HR-09 a line to review stays out of Sync all and out of the nightly run", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["startSyncRun"]);
  seedLedgerField(rig);
  seedOdooConnection(rig, 1, AURORE, "1");
  seedSyncSetting(rig, 1, AURORE, "bank_movement", true);
  const [readyMv, laterMv] = movementsOf(rig, AURORE, 2, [MV_GARAGE]);
  seedCoding(rig, { n: 1, entityId: AURORE, subjectId: MV_GARAGE, state: "to_review" });
  seedCoding(rig, { n: 2, entityId: AURORE, subjectId: readyMv!, state: "ready" });
  const { marc } = await people(rig);

  expectStatus(await callOp(rig, "startSyncRun", { who: marc, body: { entityIds: [AURORE] } }), 201, "Marc taps Sync all");
  await runAreaJobs(rig, "sync", { today: "2026-11-17", now: "2026-11-17T10:00:00+01:00" });
  expect(syncItemsOf(rig, readyMv!).filter((s) => SENT.includes(s.state)).length, "control: Sync all sends the ready line").toBeGreaterThan(0);

  seedCoding(rig, { n: 3, entityId: AURORE, subjectId: laterMv!, state: "ready" });
  await runAreaJobs(rig, "sync", NIGHT_RUN);
  expect(syncItemsOf(rig, laterMv!).filter((s) => SENT.includes(s.state)).length, "control: the nightly run sends a ready line").toBeGreaterThan(0);

  expect(syncItemsOf(rig, MV_GARAGE).filter((s) => SENT.includes(s.state)), "the line to review is never sent").toEqual([]);
  expect((await portLog(rig, "accounting", "entries")).filter((e) => textOf(e).includes(MV_GARAGE)), "the software holds nothing of it").toEqual([]);
});
