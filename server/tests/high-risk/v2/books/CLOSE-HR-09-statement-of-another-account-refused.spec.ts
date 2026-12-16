// Protects docs/spec/month-end-close.md section 9, row 9: "An uploaded statement of another company's account enters an entity".
/**
 * Row (area file): Upload a statement for IBAN …1234 to Aurore's account …7034: refused, no movement written.
 * (The demo seed's Aurore account is …2204; the read statement names …1234.)
 * Fails first on: the stub service (uploadBankStatement answers 501 not_built).
 * Fails on the built service if: the read account is not compared with the account the upload names.
 * Positive control: the counts are taken on tables that hold Aurore's rows (movements > 0 before).
 */
import { expect } from "vitest";
import { fixtureFile, readValues } from "../../rig.js";
import { AURORE, AURORE_IBAN, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, countOf, eur, expectBuilt, lit, people, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["uploadBankStatement"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("close09", { fixtures: { "close09-statement": readValues({ supplier: "Belfius Bank", total: eur(1234500), date: "2026-10-31", reference: "Statement 10/2026", iban: "BE00 0000 0000 1234" }) } });
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-049 CLOSE-HR-09 a statement of another account is refused and writes no movement", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["uploadBankStatement"]);
  const { marc } = await people(rig);
  const movements = () => countOf(rig, `SELECT count(*) FROM movement WHERE entity_id = ${lit(AURORE)}`);
  const statements = () => countOf(rig, `SELECT count(*) FROM bank_statement WHERE entity_id = ${lit(AURORE)}`);
  const before = { movements: movements(), statements: statements() };
  expect(before.movements, "control: Aurore holds movements").toBeGreaterThan(0);

  const a = await callOp(rig, "uploadBankStatement", { who: marc, body: { iban: AURORE_IBAN, file: fixtureFile("close09-statement", "application/pdf") } });
  expect(a.status, `the upload must be refused, answered ${a.status} ${a.text.slice(0, 200)}`).toBeGreaterThanOrEqual(400);
  expect(a.status, "a refusal, not a crash").toBeLessThan(500);
  expect(movements(), "no movement written").toBe(before.movements);
  expect(statements(), "no statement stored for Aurore").toBe(before.statements);
});
