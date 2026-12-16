// Protects docs/spec/accounting-coding.md section 9, row 14: "A member marks ready".
/**
 * Row (area file): Camille (member) calls `markReady`; must be `not_allowed`.
 * Section 6: `mark_ready` belongs to finance_lead and bookkeeper; a member does not hold it.
 * Fails first on: the stub service (markReady answers 501 not_built).
 * Fails on the built service if: the role policy grants mark_ready to member, or the use case skips the right.
 * Positive control: Marc (finance lead) readies the same line.
 */
import { expect } from "vitest";
import { AURORE, MV_GARAGE, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, codingStateOf, errorCode, expectBuilt, expectStatus, people, seedCoding, seedLedgerField, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["markReady"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("acc14");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-014 ACC-HR-14 a member cannot mark a line ready: not_allowed", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["markReady"]);
  seedLedgerField(rig);
  const c = seedCoding(rig, { n: 1, entityId: AURORE, subjectId: MV_GARAGE });
  const { camille, marc } = await people(rig);

  const a = await callOp(rig, "markReady", { who: camille, body: { codingIds: [c.codingId] } });
  expect(a.status, `Camille must be refused with 403, answered ${a.status} ${a.text.slice(0, 200)}`).toBe(403);
  expect(errorCode(a), "not_allowed").toBe("not_allowed");
  expect(codingStateOf(rig, c.codingId), "the line stays to_review").toBe("to_review");

  expectStatus(await callOp(rig, "markReady", { who: marc, body: { codingIds: [c.codingId] } }), 200, "control: Marc marks it ready");
  expect(codingStateOf(rig, c.codingId), "control: ready").toBe("ready");
});
