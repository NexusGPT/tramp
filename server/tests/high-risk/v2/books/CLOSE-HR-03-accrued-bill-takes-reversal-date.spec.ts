// Protects docs/spec/month-end-close.md section 9, row 3: "An accrued bill is booked again in the same month".
/**
 * Row (area file): Elec Benelux €412.30 accrued in October, then synced on 20 Nov: its accounting date must be
 * 1 Nov 2026, never 4 Nov or October. CLOSE-08: an item synced later that sits in a synced accrual takes the reversal
 * date as accounting date. The bill of the demo seed is Elec Benelux's; the accrual and its line are seeded (the
 * line's store `accrual_line` has no contract schema: an assumption listed in the handoff).
 * Fails first on: the stub service (startSyncRun, listSyncItems answer 501 not_built).
 * Fails on the built service if: the bill's sync uses its own date or the sync day, not the accrual's reversal date.
 * Positive control: the bill is synced on 20 Nov (a sync item exists for it).
 */
import { expect } from "vitest";
import { AURORE, ORG, PER, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, eur, expectBuilt, expectStatus, laneId, lit, movableClock, people, runAreaJobs, seedLedgerField, seedOdooConnection, seedStore, seedSyncSetting, seedV2, syncItemsOf, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["startSyncRun", "listSyncItems"]);

const clock = movableClock("2026-11-17T10:00:00+01:00");
let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("close03", { clock });
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-043 CLOSE-HR-03 a bill accrued in October and synced on 20 Nov is dated 1 Nov 2026", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["startSyncRun", "listSyncItems"]);
  seedLedgerField(rig);
  seedOdooConnection(rig, 1, AURORE, "1");
  seedSyncSetting(rig, 1, AURORE, "bill", false);
  const bill = rig.sql(`SELECT b.id FROM bill b JOIN supplier s ON s.id = b.supplier_id WHERE b.entity_id = ${lit(AURORE)} AND s.name LIKE 'Elec Benelux%' ORDER BY b.id LIMIT 1`)[0]?.[0];
  expect(bill, "the demo seed holds an Elec Benelux bill").toBeTruthy();
  const accrual = laneId("acr", 1);
  seedV2(rig, "accrual", { id: accrual, organisationId: ORG, entityId: AURORE, month: "2026-10", kind: "bill", state: "synced", postingDate: "2026-10-31", reversalDate: "2026-11-01", memo: "October bill accrual", lineFormat: "per_item", total: eur(41230), entryRef: "account.move,5001", reversalRef: "account.move,5002", preparedBy: PER.marc, syncedBy: PER.marc });
  seedStore(rig, "accrual_line", { id: laneId("acl", 1), accrualId: accrual, subjectType: "bill", subjectId: bill!, amount: eur(41230), included: true });
  const { marc } = await people(rig);

  clock.set("2026-11-20T10:00:00+01:00");
  expectStatus(await callOp(rig, "startSyncRun", { who: marc, body: { entityIds: [AURORE] } }), 201, "Marc syncs on 20 Nov");
  await runAreaJobs(rig, "sync", { today: "2026-11-20", now: "2026-11-20T10:00:00+01:00" });
  const items = syncItemsOf(rig, bill!);
  expect(items.length, "control: the bill was synced on 20 Nov").toBeGreaterThan(0);
  const dates = rig.sql(`SELECT to_char(accounting_date, 'YYYY-MM-DD') FROM sync_item WHERE subject_id = ${lit(bill!)}`).map((r) => r[0]);
  expect(dates, "its accounting date is the accrual's reversal date").toEqual(dates.map(() => "2026-11-01"));
});
