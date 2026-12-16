// Protects docs/spec/accounting-coding.md section 9, row 6: "A synced entry is changed in tramp only".
/**
 * Row (area file): `PATCH` sets ledger account 6150 on a synced line and answers 200; must be `conflict`.
 * Rule A7: a synced line refuses changes to fields of origin `accounting_software` or `file`.
 * Fails first on: the stub service (updateCoding answers 501 not_built).
 * Fails on the built service if: the synced check is skipped, read after the write, or compares a stale version.
 * Positive control: the same PATCH on a line still `to_review` answers 200 and stores 6150.
 */
import { expect } from "vitest";
import { AF_LEDGER, AURORE, MV_GARAGE, OPT, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, codingStateOf, errorCode, expectBuilt, expectStatus, ledgerOptionOf, movementsOf, people, seedCoding, seedLedgerField, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["updateCoding"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("acc06");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-006 ACC-HR-06 a synced line refuses a new ledger account with conflict and keeps 6120", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["updateCoding"]);
  seedLedgerField(rig);
  const [other] = movementsOf(rig, AURORE, 1, [MV_GARAGE]);
  const synced = seedCoding(rig, { n: 1, entityId: AURORE, subjectId: MV_GARAGE, state: "synced", option: OPT.o6120 });
  const open = seedCoding(rig, { n: 2, entityId: AURORE, subjectId: other!, state: "to_review", option: OPT.o6120 });
  const { marc } = await people(rig);
  const set6150 = { values: { [AF_LEDGER]: { optionId: OPT.o6150 } }, version: 1 };

  const a = await callOp(rig, "updateCoding", { who: marc, params: { codingId: synced.codingId }, body: set6150 });
  expect(a.status, `a synced line must refuse, answered ${a.status} ${a.text.slice(0, 200)}`).toBe(409);
  expect(errorCode(a), "conflict").toBe("conflict");
  expect(ledgerOptionOf(rig, synced.codingId), "the synced line keeps 6120").toBe(OPT.o6120);
  expect(codingStateOf(rig, synced.codingId), "the line stays synced").toBe("synced");

  expectStatus(await callOp(rig, "updateCoding", { who: marc, params: { codingId: open.codingId }, body: set6150 }), 200, "control: an open line takes 6150");
  expect(ledgerOptionOf(rig, open.codingId), "control: 6150 stored on the open line").toBe(OPT.o6150);
});
