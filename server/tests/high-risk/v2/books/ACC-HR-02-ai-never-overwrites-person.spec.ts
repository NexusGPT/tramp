// Protects docs/spec/accounting-coding.md section 9, row 2: "The AI overwrites a person's value, and the books get the wrong account".
/**
 * Row (area file): Camille sets 6120 on Garage Nordique; a new AI run proposes 6150 at 95; the stored value becomes
 * 6150; must stay 6120. Rule A3: the AI never touches a value set by a person; it may replace its OWN earlier value.
 * Fails first on: the stub service (updateCoding, getCoding answer 501 not_built).
 * Fails on the built service if: the AI write path replaces a person-sourced value (any confidence), or rewrites the
 * value's source.
 * Positive control (the AI run happened): a second Garage Nordique line holding only the AI's own earlier value IS
 * re-proposed to 6150 by the same run (CODING_RERUN_AFTER_FEEDBACK: same supplier and field, not ready, not synced).
 */
import { expect } from "vitest";
import { AF_LEDGER, AURORE, AURORE_IBAN, MV_GARAGE, OPT, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, expectBuilt, expectStatus, ledgerOptionOf, lit, people, portDo, runAreaJobs, seedCoding, seedLedgerField, seedMovement, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["updateCoding", "getCoding"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("acc02");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-002 ACC-HR-02 an AI run never replaces the account a person set", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["updateCoding", "getCoding"]);
  seedLedgerField(rig);
  const own = seedCoding(rig, { n: 1, entityId: AURORE, subjectId: MV_GARAGE, valueSource: "ai", option: OPT.o6040, confidence: 72 });
  const secondGarage = seedMovement(rig, { n: 5, entityId: AURORE, iban: AURORE_IBAN, date: "2026-11-03", cents: 48000, counterparty: "Garage Nordique" });
  const sibling = seedCoding(rig, { n: 2, entityId: AURORE, subjectId: secondGarage, valueSource: "ai", option: OPT.o6040, confidence: 60 });
  const { camille } = await people(rig);

  // Camille sets 6120 on the Garage Nordique payment (her override of the AI's 6040, with a note)
  const set = await callOp(rig, "updateCoding", { who: camille, params: { codingId: own.codingId }, body: { values: { [AF_LEDGER]: { optionId: OPT.o6120 } }, feedbackNote: "Garage invoices are maintenance", version: 1 } });
  expectStatus(set, 200, "Camille sets 6120");
  expect(ledgerOptionOf(rig, own.codingId), "control: 6120 is stored").toBe(OPT.o6120);

  // a new AI run proposes 6150 at 95 for every Garage Nordique line
  await portDo(rig, "ai", "answerWith", { fieldId: AF_LEDGER, optionId: OPT.o6150, confidence: 95, reason: "Fuel station receipts" });
  await runAreaJobs(rig, "coding", { today: "2026-11-17", now: "2026-11-17T10:00:00+01:00" });

  expect(ledgerOptionOf(rig, sibling.codingId), "control: the AI run happened and replaced its own earlier value on the other Garage line").toBe(OPT.o6150);
  expect(ledgerOptionOf(rig, own.codingId), "the person's 6120 must stay").toBe(OPT.o6120);
  const source = rig.sql(`SELECT source FROM coding_value WHERE coding_id = ${lit(own.codingId)} AND field_id = ${lit(AF_LEDGER)}`)[0]?.[0];
  expect(source, "the value stays the person's").toBe("person");
  const read = await callOp(rig, "getCoding", { who: camille, params: { codingId: own.codingId } });
  expectStatus(read, 200, "Camille reads the coding");
  expect(JSON.stringify(read.body), "the answer shows 6120, never 6150").toContain(OPT.o6120);
});
