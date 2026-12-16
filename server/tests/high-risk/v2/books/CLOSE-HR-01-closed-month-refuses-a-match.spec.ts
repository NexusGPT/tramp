// Protects docs/spec/month-end-close.md section 9, row 1: "A change lands in a closed month and the books disagree with tramp's package".
/**
 * Row (area file): Close Aurore October, then `POST /v1/movements/{Garage Nordique}/match`: the answer must be
 * `conflict` and the pair table unchanged.
 * Fails first on: the stub service (closePeriod, reopenPeriod answer 501 not_built).
 * Fails on the built service if: the version 1 match does not read the period of the movement's date.
 * Positive control: after Reopen the same match answers 200 (the refusal came from the closed month).
 */
import { expect } from "vitest";
import { fixtureFile, readValues } from "../../rig.js";
import { AURORE, MV_GARAGE, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, countOf, errorCode, eur, expectBuilt, expectStatus, lit, people, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["closePeriod", "reopenPeriod"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("close01", { fixtures: { "close01-invoice": readValues({ supplier: "Garage Nordique", total: eur(173140), date: "2026-10-17", reference: null }) } });
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-041 CLOSE-HR-01 a match on a payment of a closed month answers conflict and writes no pair", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["closePeriod", "reopenPeriod"]);
  const { camille, marc } = await people(rig);
  const added = await rig.call("POST", `/v1/movements/${MV_GARAGE}/documents`, { token: camille.token, body: { source: "photo", file: fixtureFile("close01-invoice") } });
  expectStatus(added, 200, "Camille photographs the invoice while October is open");
  const documentId = (added.body as { document: { id: string } }).document.id;
  const pairs = () => countOf(rig, `SELECT count(*) FROM pair WHERE movement_id = ${lit(MV_GARAGE)}`);
  const before = pairs();

  expectStatus(await callOp(rig, "closePeriod", { who: marc, params: { entityId: AURORE, month: "2026-10" }, body: { reason: "Books money test: close anyway" } }), 200, "Marc closes Aurore October");
  const m = await rig.call("POST", `/v1/movements/${MV_GARAGE}/match`, { token: camille.token, body: { documentId, acceptDifferences: [] } });
  expect(m.status, `a match in a closed month must answer 409, answered ${m.status} ${m.text.slice(0, 200)}`).toBe(409);
  expect(errorCode(m), "conflict").toBe("conflict");
  expect(pairs(), "the pair table is unchanged").toBe(before);

  expectStatus(await callOp(rig, "reopenPeriod", { who: marc, params: { entityId: AURORE, month: "2026-10" }, body: { reason: "Books money test: reopen" } }), 200, "Marc reopens October");
  expectStatus(await rig.call("POST", `/v1/movements/${MV_GARAGE}/match`, { token: camille.token, body: { documentId, acceptDifferences: [] } }), 200, "control: once reopened the match goes through");
});
