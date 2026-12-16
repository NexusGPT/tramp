// Protects docs/spec/month-end-close.md section 9, row 4: "A person of one entity sees another entity's close".
/**
 * Row (area file): Camille (Aurore only) calls `GET /v1/entities/{Lumen}/close/2026-10`: answer `not_found`, same body as
 * a missing entity.
 * Fails first on: the stub service (getClosePeriod answers 501 not_built).
 * Fails on the built service if: the entity id of the path is not checked against the session's entities.
 * Positive controls: Marc reads Lumen's October; Camille reads Aurore's.
 */

import { AURORE, LUMEN, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, expectBuilt, expectSameAsMissing, expectStatus, missingId, people, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["getClosePeriod"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("close04");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-044 CLOSE-HR-04 Camille asking for Lumen's October close gets the body of a missing entity", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["getClosePeriod"]);
  const { camille, marc } = await people(rig);
  expectStatus(await callOp(rig, "getClosePeriod", { who: marc, params: { entityId: LUMEN, month: "2026-10" } }), 200, "control: Marc reads Lumen's October");
  expectStatus(await callOp(rig, "getClosePeriod", { who: camille, params: { entityId: AURORE, month: "2026-10" } }), 200, "control: Camille reads Aurore's October");
  const missing = missingId("ent");
  await expectSameAsMissing(
    rig,
    "Camille reads Lumen's close",
    () => callOp(rig, "getClosePeriod", { who: camille, params: { entityId: LUMEN, month: "2026-10" } }),
    () => callOp(rig, "getClosePeriod", { who: camille, params: { entityId: missing, month: "2026-10" } }),
    LUMEN,
    missing,
  );
});
