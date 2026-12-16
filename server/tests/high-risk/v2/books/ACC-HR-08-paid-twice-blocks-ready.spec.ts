// Protects docs/spec/accounting-coding.md section 9, row 8: "A paid-twice movement is booked twice".
/**
 * Row (area file): Lumière Print's second €312.00 is marked ready while its duplicate is undecided; must be refused.
 * Rule A5: Ready needs no undecided paid-twice on the movement (ACC-43). The demo seed's Lumiere Print pair
 * (€1,881.01 on 10 and 12 Nov, one undecided `duplicate` row) stands in for the area file's €312.00 pair.
 * Fails first on: the stub service (markReady answers 501 not_built).
 * Fails on the built service if: markReady reads only the coding's fields and not the movement's duplicate.
 * Positive control: the same request readies a fully coded line with no duplicate (Garage Nordique).
 */
import { expect } from "vitest";
import { AURORE, MV_GARAGE, MV_LUMIERE_1, MV_LUMIERE_2, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, codingStateOf, countOf, expectBuilt, expectStatus, lit, people, seedCoding, seedLedgerField, textOf, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["markReady"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("acc08");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-008 ACC-HR-08 the second payment of an undecided paid-twice pair cannot be marked ready", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["markReady"]);
  expect(
    countOf(rig, `SELECT count(*) FROM duplicate WHERE verdict IS NULL AND ${lit(MV_LUMIERE_2)} IN (first_movement_id, second_movement_id) AND ${lit(MV_LUMIERE_1)} IN (first_movement_id, second_movement_id)`),
    "the demo seed holds the undecided Lumiere Print pair",
  ).toBe(1);
  seedLedgerField(rig);
  const second = seedCoding(rig, { n: 1, entityId: AURORE, subjectId: MV_LUMIERE_2 });
  const clean = seedCoding(rig, { n: 2, entityId: AURORE, subjectId: MV_GARAGE });
  const { marc } = await people(rig);

  const a = await callOp(rig, "markReady", { who: marc, body: { codingIds: [second.codingId, clean.codingId] } });
  expectStatus(a, 200, "markReady answers done and failed lists");
  expect(codingStateOf(rig, second.codingId), "the paid-twice line stays to_review").toBe("to_review");
  expect(textOf(a.body), "the answer names the refused line").toContain(second.codingId);
  expect(codingStateOf(rig, clean.codingId), "control: a line with no duplicate becomes ready").toBe("ready");
});
