// Protects docs/spec/accounting-coding.md section 9, row 1: "A person sees another entity's coding".
/**
 * Row (area file): Camille (Aurore only) calls `GET /v1/codings/cod_lumen0002` of a Lumen movement and gets 200;
 * must be `not_found`.
 * Fails first on: the stub service (getCoding, listReview answer 501 not_built).
 * Fails on the built service if: the coding scope resolver reads the record before checking the session's entities,
 * answers 200/403 for a Lumen coding, or the review list carries a Lumen row for Camille.
 * Positive controls: Marc (finance lead) reads the Lumen coding (200, same id); Camille reads her Aurore coding and
 * her review list holds it.
 */
import { expect } from "vitest";
import { AURORE, LUMEN, MV_GARAGE, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, expectBuilt, expectSameAsMissing, expectStatus, firstMovementOf, missingId, people, seedCoding, seedLedgerField, textOf, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["getCoding", "listReview"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("acc01");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-001 ACC-HR-01 a member never reads a coding of another entity: same answer as a missing coding", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["getCoding", "listReview"]);
  seedLedgerField(rig);
  const lumenMv = firstMovementOf(rig, LUMEN);
  const lumen = seedCoding(rig, { n: 2, entityId: LUMEN, subjectId: lumenMv });
  const aurore = seedCoding(rig, { n: 1, entityId: AURORE, subjectId: MV_GARAGE });
  const { camille, marc } = await people(rig);

  // controls: the Lumen coding exists and an in-scope person reads it; Camille reads her own
  const marcRead = await callOp(rig, "getCoding", { who: marc, params: { codingId: lumen.codingId } });
  expectStatus(marcRead, 200, "control: Marc reads the Lumen coding");
  expect(textOf(marcRead.body), "control: the answer is that coding").toContain(lumen.codingId);
  expectStatus(await callOp(rig, "getCoding", { who: camille, params: { codingId: aurore.codingId } }), 200, "control: Camille reads her Aurore coding");

  // the row: Camille asks for the Lumen coding
  const missing = missingId("cod");
  await expectSameAsMissing(
    rig,
    "Camille reads a Lumen coding",
    () => callOp(rig, "getCoding", { who: camille, params: { codingId: lumen.codingId } }),
    () => callOp(rig, "getCoding", { who: camille, params: { codingId: missing } }),
    lumen.codingId,
    missing,
  );

  // the review list: her Aurore line is there (control), the Lumen line is not
  const list = await callOp(rig, "listReview", { who: camille });
  expectStatus(list, 200, "Camille lists the review list");
  expect(textOf(list.body), "control: Camille's review list holds her Aurore coding").toContain(aurore.codingId);
  expect(textOf(list.body), "Camille's review list must hold no Lumen coding").not.toContain(lumen.codingId);
  expect(textOf(list.body), "Camille's review list must name no Lumen movement").not.toContain(lumenMv);
});
