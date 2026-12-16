// Protects docs/spec/accounting-sync.md section 9, row 4: "A synced entry changed in tramp and the books disagree".
/**
 * Row (area file): A `PATCH` of the account of a synced movement must answer `conflict` and leave the coding unchanged.
 * Rule: "After sync the accounting fields and the amount lock; the memo stays editable." Unlike ACC-HR-06 (a seeded
 * synced line), the line here becomes synced through a real sync run, so the lock is the one the sync writes.
 * Fails first on: the stub service (startSyncRun, updateCoding answer 501 not_built).
 * Fails on the built service if: the sync records `synced` on sync_item but leaves coding.state at `ready`.
 * Positive controls: before the sync the same PATCH answers 200; after the sync the coding is `synced`.
 */
import { expect } from "vitest";
import { AF_LEDGER, AURORE, MV_GARAGE, OPT, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, codingStateOf, errorCode, expectBuilt, expectStatus, ledgerOptionOf, people, runAreaJobs, seedCoding, seedLedgerField, seedOdooConnection, seedSyncSetting, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["startSyncRun", "updateCoding", "getCoding"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("sync04");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-024 SYNC-HR-04 after a real sync, changing the account answers conflict and keeps the booked one", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["startSyncRun", "updateCoding", "getCoding"]);
  seedLedgerField(rig);
  seedOdooConnection(rig, 1, AURORE, "1");
  seedSyncSetting(rig, 1, AURORE, "bank_movement", false);
  const c = seedCoding(rig, { n: 1, entityId: AURORE, subjectId: MV_GARAGE, state: "ready", option: OPT.o6150 });
  const { marc } = await people(rig);
  const read = async () => ((await callOp(rig, "getCoding", { who: marc, params: { codingId: c.codingId } })).body as { version?: number } | null)?.version ?? 1;

  expectStatus(await callOp(rig, "updateCoding", { who: marc, params: { codingId: c.codingId }, body: { values: { [AF_LEDGER]: { optionId: OPT.o6120 } }, version: await read() } }), 200, "control: before the sync, 6120 is set");
  expectStatus(await callOp(rig, "startSyncRun", { who: marc, body: { entityIds: [AURORE] } }), 201, "Marc taps Sync all");
  await runAreaJobs(rig, "sync", { today: "2026-11-17", now: "2026-11-17T10:00:00+01:00" });
  expect(codingStateOf(rig, c.codingId), "control: the sync locked the line").toBe("synced");

  const a = await callOp(rig, "updateCoding", { who: marc, params: { codingId: c.codingId }, body: { values: { [AF_LEDGER]: { optionId: OPT.o6150 } }, version: await read() } });
  expect(a.status, `a synced line must refuse, answered ${a.status} ${a.text.slice(0, 200)}`).toBe(409);
  expect(errorCode(a), "conflict").toBe("conflict");
  expect(ledgerOptionOf(rig, c.codingId), "the booked 6120 stays").toBe(OPT.o6120);
});
