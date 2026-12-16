// Protects docs/spec/multi-entity.md section 9, row 11: "Books wrong: past movements moved".
/**
 * Row (area file): Moving BE68 5390 0754 7034 to Lumen effective 17 Nov re-files the 16 Nov movement; it must stay in
 * Aurore. (The demo seed's Aurore account is BE12 3456 7890 2204.)
 * Fails first on: the stub service (moveBankAccount, getEntity answer 501 not_built).
 * Fails on the built service if: the move updates every movement of the account, not those from the effective date.
 * Positive control: the account is Lumen's after the move (getEntity of Lumen lists it).
 */
import { expect } from "vitest";
import { AURORE, AURORE_IBAN, LUMEN, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, expectBuilt, expectStatus, lit, people, seedMovement, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["moveBankAccount", "getEntity"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("ent11");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-091 ENT-HR-11 moving a bank account to Lumen from 17 Nov leaves the 16 Nov payment in Aurore", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["moveBankAccount", "getEntity"]);
  const sixteenth = seedMovement(rig, { n: 1, entityId: AURORE, iban: AURORE_IBAN, date: "2026-11-16", cents: 12345, counterparty: "Papeterie Ouest" });
  const before = rig.sql(`SELECT count(*) FROM movement WHERE entity_id = ${lit(AURORE)} AND bank_account_iban = '${AURORE_IBAN}'`)[0]?.[0];
  const { marc } = await people(rig);

  expectStatus(await callOp(rig, "moveBankAccount", { who: marc, params: { entityId: AURORE, iban: AURORE_IBAN }, body: { toEntityId: LUMEN, effectiveOn: "2026-11-17" } }), 200, "Marc moves the account from 17 Nov");
  const lumen = await callOp(rig, "getEntity", { who: marc, params: { entityId: LUMEN } });
  expectStatus(lumen, 200, "Marc reads Lumen");
  expect(lumen.text.replace(/\s/g, ""), "control: the account is Lumen's now").toContain(AURORE_IBAN.replace(/\s/g, ""));
  expect(rig.sql(`SELECT entity_id FROM movement WHERE id = ${lit(sixteenth)}`)[0]?.[0], "the 16 Nov payment stays in Aurore").toBe(AURORE);
  expect(rig.sql(`SELECT count(*) FROM movement WHERE entity_id = ${lit(AURORE)} AND bank_account_iban = '${AURORE_IBAN}'`)[0]?.[0], "no earlier payment left Aurore").toBe(before);
});
