// Protects docs/spec/accounting-coding.md section 9, row 5: "A split in the wrong currency".
/**
 * Row (area file): A $120.00 movement is split in euro lines summing to €110.00 and accepted; must be `invalid`.
 * Rule A10: splits are in the item's original currency.
 * Fails first on: the stub service (splitMovement answers 501 not_built).
 * Fails on the built service if: lines of another currency are stored, or lines are compared after a conversion.
 * Positive control: $60.00 + $60.00 is accepted and stored in USD.
 * Needs: the movement table keeps a currency other than EUR (multi-entity.md; version 1 checks amount_currency = 'EUR').
 */
import { expect } from "vitest";
import { AF_LEDGER, AURORE, AURORE_IBAN, OPT, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, eur, errorCode, expectBuilt, expectStatus, lit, moneyOf, people, seedCoding, seedLedgerField, seedMovement, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["splitMovement"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("acc05");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-005 ACC-HR-05 a $120.00 payment split in euro lines is refused as invalid", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["splitMovement"]);
  seedLedgerField(rig);
  const usd = seedMovement(rig, { n: 1, entityId: AURORE, iban: AURORE_IBAN, date: "2026-11-09", cents: 12000, currency: "USD", counterparty: "Figma Inc." });
  seedCoding(rig, { n: 1, entityId: AURORE, subjectId: usd });
  const { marc } = await people(rig);
  const value = { [AF_LEDGER]: { optionId: OPT.o6040 } };
  const lines = () => rig.sql(`SELECT id FROM movement_line WHERE movement_id = ${lit(usd)}`).map((r) => r[0]!);

  const euro = await callOp(rig, "splitMovement", { who: marc, params: { movementId: usd }, body: { lines: [{ amount: eur(5500), memo: "Seats", values: value }, { amount: eur(5500), memo: "Storage", values: value }] } });
  expect(euro.status, `euro lines on a dollar payment must be refused, answered ${euro.status} ${euro.text.slice(0, 200)}`).toBe(400);
  expect(errorCode(euro), "refused as invalid (currency)").toBe("invalid");
  expect(lines(), "no line is stored").toEqual([]);

  const usdLine = (cents: number, memo: string) => ({ amount: { cents, currency: "USD" }, memo, values: value });
  expectStatus(await callOp(rig, "splitMovement", { who: marc, params: { movementId: usd }, body: { lines: [usdLine(6000, "Seats"), usdLine(6000, "Storage")] } }), 200, "control: $60.00 + $60.00");
  const stored = lines().map((id) => moneyOf(rig, "movement_line", id, "amount"));
  expect(stored, "control: two dollar lines").toEqual([{ cents: 6000, currency: "USD" }, { cents: 6000, currency: "USD" }]);
});
