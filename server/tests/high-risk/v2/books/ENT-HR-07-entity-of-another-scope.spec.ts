// Protects docs/spec/multi-entity.md section 9, row 7: "Wrong person's data: entity scope".
/**
 * Row (area file): Camille, member of Aurore only, calls `GET /v1/entities/{Lumen's id}` and gets 200; it must answer
 * `not_found`.
 * Fails first on: the stub service (getEntity answers 501 not_built).
 * Fails on the built service if: the entity is read by organisation, not by the session's entities.
 * Positive controls: Marc reads Lumen; Camille reads Aurore.
 */

import { AURORE, LUMEN, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, expectBuilt, expectSameAsMissing, expectStatus, missingId, people, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["getEntity"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("ent07");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-087 ENT-HR-07 Camille asking for Lumen gets the body of a missing entity", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["getEntity"]);
  const { camille, marc } = await people(rig);
  expectStatus(await callOp(rig, "getEntity", { who: marc, params: { entityId: LUMEN } }), 200, "control: Marc reads Lumen");
  expectStatus(await callOp(rig, "getEntity", { who: camille, params: { entityId: AURORE } }), 200, "control: Camille reads Aurore");
  const missing = missingId("ent");
  await expectSameAsMissing(rig, "Camille reads Lumen", () => callOp(rig, "getEntity", { who: camille, params: { entityId: LUMEN } }), () => callOp(rig, "getEntity", { who: camille, params: { entityId: missing } }), LUMEN, missing);
});
