// Protects docs/spec/accounting-sync.md section 9, row 2: "An entry lands in the wrong entity's company".
/**
 * Row (area file): An Aurore movement of €452.00 synced while Lumen and Aurore share one Odoo database must appear in
 * Aurore's company and nowhere in Lumen's. Section 5: each accounting connection names its remote_company_id.
 * Fails first on: the stub service (startSyncRun answers 501 not_built).
 * Fails on the built service if: the push picks the connection or company by organisation, not by the subject's entity.
 * Positive control: the entry exists, in company 1 (Aurore's).
 */
import { expect } from "vitest";
import { AURORE, AURORE_IBAN, LUMEN, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, expectBuilt, expectStatus, people, portLog, runAreaJobs, seedCoding, seedLedgerField, seedMovement, seedOdooConnection, seedSyncSetting, textOf, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["startSyncRun"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("sync02");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-022 SYNC-HR-02 an Aurore payment lands in Aurore's company of a shared Odoo, never in Lumen's", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["startSyncRun"]);
  seedLedgerField(rig);
  const aurore = seedOdooConnection(rig, 1, AURORE, "1");
  const lumen = seedOdooConnection(rig, 2, LUMEN, "2");
  seedSyncSetting(rig, 1, AURORE, "bank_movement", false);
  seedSyncSetting(rig, 2, LUMEN, "bank_movement", false);
  const mv = seedMovement(rig, { n: 1, entityId: AURORE, iban: AURORE_IBAN, date: "2026-11-12", cents: 45200, counterparty: "Papeterie Ouest" });
  seedCoding(rig, { n: 1, entityId: AURORE, subjectId: mv, state: "ready" });
  const { marc } = await people(rig);

  expectStatus(await callOp(rig, "startSyncRun", { who: marc, body: { entityIds: [AURORE, LUMEN] } }), 201, "Marc syncs both centres");
  await runAreaJobs(rig, "sync", { today: "2026-11-17", now: "2026-11-17T10:00:00+01:00" });
  const entries = (await portLog<{ connectionId?: string; remoteCompanyId?: string }>(rig, "accounting", "entries")).filter((e) => textOf(e).includes(mv));
  expect(entries.filter((e) => e.remoteCompanyId === "1" || e.connectionId === aurore).length, "control: the €452.00 entry is in Aurore's company").toBe(1);
  expect(entries.filter((e) => e.remoteCompanyId === "2" || e.connectionId === lumen), "nothing of it in Lumen's company").toEqual([]);
});
