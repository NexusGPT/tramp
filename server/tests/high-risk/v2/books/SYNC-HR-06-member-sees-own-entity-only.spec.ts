// Protects docs/spec/accounting-sync.md section 9, row 6: "A member outside Aurore sees its entries".
/**
 * Row (area file): A member scoped to Lumen listing sync items must get no Aurore row.
 * Fails first on: the stub service (listSyncItems answers 501 not_built).
 * Fails on the built service if: the unfiltered list is not limited to the session's entities.
 * Positive control: Sofia (member of Lumen) sees the Lumen item in the same list.
 */
import { expect } from "vitest";
import { AURORE, LUMEN, MV_GARAGE, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, expectBuilt, expectStatus, firstMovementOf, people, seedOdooConnection, seedSyncItem, textOf, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["listSyncItems"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("sync06");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-026 SYNC-HR-06 a member of Lumen lists sync items and sees no Aurore row", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["listSyncItems"]);
  const conA = seedOdooConnection(rig, 1, AURORE, "1");
  const conL = seedOdooConnection(rig, 2, LUMEN, "2");
  const lumenMv = firstMovementOf(rig, LUMEN);
  const auroreItem = seedSyncItem(rig, { n: 1, subjectId: MV_GARAGE, connectionId: conA, state: "synced", cents: 173140 });
  const lumenItem = seedSyncItem(rig, { n: 2, subjectId: lumenMv, connectionId: conL, state: "synced", cents: 4500 });
  const { sofia } = await people(rig);

  const list = await callOp(rig, "listSyncItems", { who: sofia });
  expectStatus(list, 200, "Sofia lists sync items");
  expect(textOf(list.body), "control: Sofia sees the Lumen item").toContain(lumenItem);
  expect(textOf(list.body), "no Aurore item").not.toContain(auroreItem);
  expect(textOf(list.body), "no Aurore payment").not.toContain(MV_GARAGE);
});
