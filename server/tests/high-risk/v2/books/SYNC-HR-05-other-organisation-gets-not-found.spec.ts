// Protects docs/spec/accounting-sync.md section 9, row 5: "Another organisation's sync items read".
/**
 * Row (area file): A session of another organisation asking `GET /v1/accounting/sync-items?entityId=<Aurore>` must get
 * `not_found`, not an empty list with 200.
 * Fails first on: the stub service (listSyncItems answers 501 not_built).
 * Fails on the built service if: the entity filter is applied as a WHERE on the list (an empty 200) instead of a scope
 * check of the entity id.
 * Positive controls: Marc's same request lists the Aurore item; the other organisation's request for an entity id that
 * does not exist answers the same body.
 */
import { expect } from "vitest";
import { freshEmail } from "../../rig.js";
import { AURORE, MV_GARAGE, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, expectBuilt, expectSameAsMissing, expectStatus, missingId, people, seedOdooConnection, seedSyncItem, textOf, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["listSyncItems"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("sync05");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-025 SYNC-HR-05 another organisation asking for Aurore's sync items gets not_found, never an empty list", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["listSyncItems"]);
  const con = seedOdooConnection(rig, 1, AURORE, "1");
  const item = seedSyncItem(rig, { n: 1, subjectId: MV_GARAGE, connectionId: con, state: "synced", cents: 173140 });
  const { marc } = await people(rig);
  const other = await rig.signUp({ email: freshEmail("sync05"), personName: "Other Owner", organisationName: "Other Group", firstEntityName: "Other Centre" });

  const own = await callOp(rig, "listSyncItems", { who: marc, query: { entityId: AURORE } });
  expectStatus(own, 200, "control: Marc lists Aurore's sync items");
  expect(textOf(own.body), "control: the item is listed").toContain(item);

  const missing = missingId("ent");
  await expectSameAsMissing(
    rig,
    "another organisation lists Aurore's sync items",
    () => callOp(rig, "listSyncItems", { who: other, query: { entityId: AURORE } }),
    () => callOp(rig, "listSyncItems", { who: other, query: { entityId: missing } }),
    AURORE,
    missing,
  );
});
