// Protects docs/spec/accounting-sync.md section 9, row 13: "A disconnected software still receives entries".
/**
 * Row (area file): After Disconnect, the nightly run must send nothing to that Odoo.
 * Fails first on: the stub service (disconnectConnection answers 501 not_built).
 * Fails on the built service if: the nightly run reads connections without their state, or Disconnect leaves them active.
 * Positive control: the nightly run before the Disconnect sends a ready line to that Odoo.
 */
import { expect } from "vitest";
import { AURORE, MV_GARAGE, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, expectBuilt, expectStatus, movementsOf, people, portLog, runAreaJobs, seedCoding, seedLedgerField, seedOdooConnection, seedSyncSetting, syncItemsOf, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["disconnectConnection"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("sync13");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-033 SYNC-HR-13 after Disconnect the nightly run sends nothing to that Odoo", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["disconnectConnection"]);
  seedLedgerField(rig);
  const con = seedOdooConnection(rig, 1, AURORE, "1");
  seedSyncSetting(rig, 1, AURORE, "bank_movement", true);
  const [after] = movementsOf(rig, AURORE, 1, [MV_GARAGE]);
  seedCoding(rig, { n: 1, entityId: AURORE, subjectId: MV_GARAGE, state: "ready" });
  const { marc } = await people(rig);
  const callsTo = async () => (await portLog<{ connectionId?: string }>(rig, "accounting")).filter((c) => c.connectionId === con).length;

  await runAreaJobs(rig, "sync", { today: "2026-11-17", now: "2026-11-17T00:00:00+01:00" });
  const before = await callsTo();
  expect(before, "control: the first nightly run pushed to this Odoo").toBeGreaterThan(0);

  expectStatus(await callOp(rig, "disconnectConnection", { who: marc, params: { connectionId: con }, body: { confirmName: "Centre Aurore" } }), 200, "Marc disconnects Odoo");
  seedCoding(rig, { n: 2, entityId: AURORE, subjectId: after!, state: "ready" });
  await runAreaJobs(rig, "sync", { today: "2026-11-18", now: "2026-11-18T00:00:00+01:00" });
  expect(await callsTo(), "no call reaches the disconnected Odoo").toBe(before);
  expect(syncItemsOf(rig, after!).filter((s) => s.connectionId === con && ["queued", "synced"].includes(s.state)), "no item for it").toEqual([]);
});
