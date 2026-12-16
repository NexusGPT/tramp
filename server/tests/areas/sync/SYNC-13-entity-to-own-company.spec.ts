import { afterAll, beforeAll, expect, it } from "vitest";
import {
  AURORE, AURORE_IBAN, LUMEN, LUMEN_IBAN, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, callOp, expectStatus, people, runAreaJobs, seedCoding, seedLedgerField, seedMovement, seedOdooConnection,
  seedSyncSetting,
} from "../../high-risk/v2/books/kit.js";
import type { Rig } from "../../high-risk/v2/books/kit.js";
import type { FakeAccountingPort } from "../../../src/adapters/accounting/fake.js";
import { syncRig } from "./setup.js";

// docs/spec/accounting-sync.md section 3, SYNC-13 (P1). Check that can fail: "An Aurore movement never lands in Lumen's
// company, even when both are in one Odoo database".
let rig: Rig;
let software: FakeAccountingPort;
beforeAll(async () => {
  ({ rig, software } = await syncRig("p113"));
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

it("SYNC-13 one run over Aurore and Lumen sends each entity's payments to its own company of one Odoo database", { timeout: TEST_TIMEOUT_MS }, async () => {
  seedLedgerField(rig);
  const conAurore = seedOdooConnection(rig, 1, AURORE, "1");
  const conLumen = seedOdooConnection(rig, 2, LUMEN, "2");
  seedSyncSetting(rig, 1, AURORE, "bank_movement", false);
  seedSyncSetting(rig, 2, LUMEN, "bank_movement", false);
  const aurore = [0, 1, 2].map((i) => seedMovement(rig, { n: 40 + i, entityId: AURORE, iban: AURORE_IBAN, date: "2026-11-12", cents: 4500 + i, counterparty: `Aurore supplier ${i}` }));
  const lumen = [0, 1].map((i) => seedMovement(rig, { n: 50 + i, entityId: LUMEN, iban: LUMEN_IBAN, date: "2026-11-12", cents: 7700 + i, counterparty: `Lumen supplier ${i}` }));
  [...aurore, ...lumen].forEach((mv, i) => seedCoding(rig, { n: 40 + i, entityId: i < 3 ? AURORE : LUMEN, subjectId: mv, state: "ready" }));
  const { marc } = await people(rig);

  const started = await callOp(rig, "startSyncRun", { who: marc, body: { entityIds: [AURORE, LUMEN] } });
  expectStatus(started, 201, "Marc syncs both centres in one tap");
  expect((started.body as { runs: unknown[] }).runs.length, "one run per company").toBe(2);
  await runAreaJobs(rig, "sync", { today: "2026-11-17", now: "2026-11-17T10:00:00+01:00" });

  const entries = await software.syncEntries();
  const companyOf = (mv: string) => entries.filter((e) => e.reference === `tramp ${mv}`).map((e) => `${e.connectionId}|${e.remoteCompanyId}`);
  for (const mv of aurore) expect(companyOf(mv), `${mv} is in Aurore's company only`).toEqual([`${conAurore}|1`]);
  for (const mv of lumen) expect(companyOf(mv), `${mv} is in Lumen's company only`).toEqual([`${conLumen}|2`]);
  expect(entries.filter((e) => [...aurore, ...lumen].some((mv) => e.reference === `tramp ${mv}`)).length, "control: all five payments were sent").toBe(5);
});
