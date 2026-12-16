// Protects docs/spec/month-end-close.md section 9, row 2: "An accrual is booked twice, doubling October's costs".
/**
 * Row (area file): Sync Aurore's October bill accrual twice, the second time from another session at once: exactly one
 * Odoo entry ref and one `synced` accrual.
 * Fails first on: the stub service (syncAccrual answers 501 not_built).
 * Fails on the built service if: the two calls both read `draft` and both push (no lock or unique key on the accrual).
 * Positive control: one of the two calls answers 200 and the accrual is `synced` with its entry ref.
 */
import { expect } from "vitest";
import { AURORE, ORG, PER, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, eur, expectBuilt, laneId, lit, people, portLog, seedOdooConnection, seedV2, textOf, booksGate } from "./kit.js";
import { EMAIL } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["syncAccrual"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("close02");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-042 CLOSE-HR-02 two syncs of one accrual at once give one Odoo entry and one synced accrual", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["syncAccrual"]);
  seedOdooConnection(rig, 1, AURORE, "1");
  const accrual = laneId("acr", 1);
  seedV2(rig, "accrual", { id: accrual, organisationId: ORG, entityId: AURORE, month: "2026-10", kind: "bill", state: "draft", postingDate: "2026-10-31", reversalDate: "2026-11-01", memo: "October bill accrual", lineFormat: "per_item", total: eur(41230), entryRef: null, reversalRef: null, preparedBy: PER.marc, syncedBy: null });
  const { marc } = await people(rig);
  const marc2 = await rig.signIn(EMAIL.marc);

  const answers = await Promise.all([
    callOp(rig, "syncAccrual", { who: marc, params: { accrualId: accrual } }),
    callOp(rig, "syncAccrual", { who: marc2, params: { accrualId: accrual } }),
  ]);
  expect(answers.filter((a) => a.status === 200).length, `control: one sync goes through (${answers.map((a) => a.status).join(", ")})`).toBeGreaterThanOrEqual(1);
  const row = rig.sql(`SELECT state, coalesce(entry_ref, '') FROM accrual WHERE id = ${lit(accrual)}`)[0];
  expect(row?.[0], "the accrual is synced").toBe("synced");
  expect(row?.[1], "with one entry ref").not.toBe("");
  const entries = (await portLog(rig, "accounting", "entries")).filter((e) => textOf(e).includes(accrual));
  expect(entries.length, "Odoo holds exactly one entry for the accrual").toBe(1);
  expect(Number(rig.sql(`SELECT count(*) FROM sync_item WHERE subject_id = ${lit(accrual)} AND subject_type = 'accrual' AND state = 'synced'`)[0]?.[0]), "one synced sync item").toBe(1);
});
