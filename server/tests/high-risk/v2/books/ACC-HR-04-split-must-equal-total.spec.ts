// Protects docs/spec/accounting-coding.md section 9, row 4: "A split that misses the total books the wrong amount".
/**
 * Row (area file): Lines €1,000.00 + €731.39 on the €1,731.40 movement are accepted as ready; must be refused.
 * Rules 5.3 and A5: the sum of a movement's lines equals the movement's amount, or the movement cannot be ready.
 * Fails first on: the stub service (splitMovement answers 501 not_built).
 * Fails on the built service if: a split one cent short is stored (lines or line codings), so it can be marked ready.
 * Positive control: €1,000.00 + €731.40 is accepted: 2 lines summing exactly 173140 cents.
 */
import { expect } from "vitest";
import { AF_LEDGER, AURORE, MV_GARAGE, OPT, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, eur, errorCode, expectBuilt, expectStatus, lit, moneyOf, people, seedCoding, seedLedgerField, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["splitMovement"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("acc04");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

const line = (cents: number, memo: string) => ({ amount: eur(cents), memo, values: { [AF_LEDGER]: { optionId: OPT.o6120 } } });

gate.it("TESTS-MONEY-BOOKS-004 ACC-HR-04 a split of €1,731.39 on a €1,731.40 payment is refused and nothing becomes ready", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["splitMovement"]);
  seedLedgerField(rig);
  const unsplit = seedCoding(rig, { n: 1, entityId: AURORE, subjectId: MV_GARAGE });
  const { marc } = await people(rig);
  const lines = () => rig.sql(`SELECT id FROM movement_line WHERE movement_id = ${lit(MV_GARAGE)} ORDER BY position`).map((r) => r[0]!);

  const short = await callOp(rig, "splitMovement", { who: marc, params: { movementId: MV_GARAGE }, body: { lines: [line(100000, "Service"), line(73139, "Parts")] } });
  expect(short.status, `a split one cent short must be refused, answered ${short.status} ${short.text.slice(0, 200)}`).toBe(400);
  expect(errorCode(short), "refused as invalid (sum)").toBe("invalid");
  expect(lines(), "no line is stored").toEqual([]);

  expect(rig.sql(`SELECT id FROM coding WHERE subject_type = 'movement_line'`), "no line coding exists for a refused split").toEqual([]);
  expect(rig.sql(`SELECT state FROM coding WHERE id = ${lit(unsplit.codingId)}`)[0]?.[0], "the payment keeps its one unsplit coding").toBe("to_review");

  // control: the exact split is accepted
  expectStatus(await callOp(rig, "splitMovement", { who: marc, params: { movementId: MV_GARAGE }, body: { lines: [line(100000, "Service"), line(73140, "Parts")] } }), 200, "control: €1,000.00 + €731.40");
  const stored = lines();
  expect(stored.length, "control: 2 lines stored").toBe(2);
  const sum = stored.reduce((s, id) => s + (moneyOf(rig, "movement_line", id, "amount")?.cents ?? Number.NaN), 0);
  expect(sum, "control: the lines add up to the payment, to the cent").toBe(173140);
});
