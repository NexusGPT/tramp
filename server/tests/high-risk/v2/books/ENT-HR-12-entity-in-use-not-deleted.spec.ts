// Protects docs/spec/multi-entity.md section 9, row 12: "Records lost: delete an entity in use".
/**
 * Row (area file): `deleteEntity` on Cobalt, which holds movements, succeeds; it must answer `conflict` and delete nothing.
 * Fails first on: the stub service (deleteEntity answers 501 not_built).
 * Fails on the built service if: the delete cascades, or checks only some of the stores holding the entity.
 * Positive control: an empty entity deletes with 200.
 */
import { expect } from "vitest";
import { COBALT, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, countOf, errorCode, expectBuilt, expectStatus, lit, people, seedEntity, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["deleteEntity"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("ent12");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-092 ENT-HR-12 deleting Cobalt, which holds movements, answers conflict and deletes nothing", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["deleteEntity"]);
  const empty = seedEntity(rig, 1, "Centre Vide", []);
  const { marc } = await people(rig);
  const movements = () => countOf(rig, `SELECT count(*) FROM movement WHERE entity_id = ${lit(COBALT)}`);
  const before = movements();
  expect(before, "control: Cobalt holds movements").toBeGreaterThan(0);

  const a = await callOp(rig, "deleteEntity", { who: marc, params: { entityId: COBALT }, body: { confirmName: "Centre Cobalt" } });
  expect(a.status, `must be 409, answered ${a.status} ${a.text.slice(0, 200)}`).toBe(409);
  expect(errorCode(a), "conflict").toBe("conflict");
  expect(countOf(rig, `SELECT count(*) FROM entity WHERE id = ${lit(COBALT)}`), "Cobalt is still there").toBe(1);
  expect(movements(), "none of its movements deleted").toBe(before);

  expectStatus(await callOp(rig, "deleteEntity", { who: marc, params: { entityId: empty }, body: { confirmName: "Centre Vide" } }), 200, "control: an empty entity deletes");
});
