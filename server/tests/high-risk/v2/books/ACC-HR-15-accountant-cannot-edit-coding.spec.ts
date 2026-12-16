// Protects docs/spec/accounting-coding.md section 9, row 15: "An accountant changes the books' values".
/**
 * Row (area file): Nadia (`accountant`, Fiduciaire Meuse) calls `updateCoding` on an Aurore line; must be `not_allowed`,
 * while the same call as "Centre bookkeeper" answers 200. Section 6: the accountant holds `read_coding` only.
 * The demo seed's accountant (accountant@fiduciaire-example.test, role accountant, whole organisation) stands in for
 * Nadia. The control is Marc (finance lead holds edit_coding); the built-in bookkeeper role is security-roles.md's
 * and its control belongs to that area's checks.
 * Fails first on: the stub service (updateCoding, getCoding answer 501 not_built).
 * Fails on the built service if: the accountant's organisation-wide scope is read as a right to edit.
 * Positive controls: the accountant READS the line (200, read_coding); Marc's same update answers 200.
 */
import { expect } from "vitest";
import { AF_LEDGER, AURORE, MV_GARAGE, OPT, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, errorCode, expectBuilt, expectStatus, ledgerOptionOf, people, seedCoding, seedLedgerField, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["updateCoding", "getCoding"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("acc15");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-015 ACC-HR-15 the accountant reads but cannot change a coding: not_allowed", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["updateCoding", "getCoding"]);
  seedLedgerField(rig);
  const c = seedCoding(rig, { n: 1, entityId: AURORE, subjectId: MV_GARAGE, option: OPT.o6120 });
  const { accountant, marc } = await people(rig);
  const body = { values: { [AF_LEDGER]: { optionId: OPT.o6150 } }, version: 1 };

  expectStatus(await callOp(rig, "getCoding", { who: accountant, params: { codingId: c.codingId } }), 200, "control: the accountant reads the line");
  const a = await callOp(rig, "updateCoding", { who: accountant, params: { codingId: c.codingId }, body });
  expect(a.status, `the accountant must be refused with 403, answered ${a.status} ${a.text.slice(0, 200)}`).toBe(403);
  expect(errorCode(a), "not_allowed").toBe("not_allowed");
  expect(ledgerOptionOf(rig, c.codingId), "the value is unchanged").toBe(OPT.o6120);

  expectStatus(await callOp(rig, "updateCoding", { who: marc, params: { codingId: c.codingId }, body }), 200, "control: Marc's same update");
  expect(ledgerOptionOf(rig, c.codingId), "control: 6150 stored").toBe(OPT.o6150);
});
