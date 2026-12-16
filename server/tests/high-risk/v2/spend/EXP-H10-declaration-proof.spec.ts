/**
 * Protects docs/spec/expenses.md section 9, row H10 "A declaration loses its proof":
 * "After Lucas signs a declaration on the €32.00 parking, `DELETE …/receipts/{id}` answers `conflict`."
 *
 * Fails first on: the stub (getExpense answers 501).
 * Fails on the built service if: the signed declaration's document can be deleted, or the document is gone after the try.
 * Positive control: on a second expense, an ordinary photo receipt Lucas added himself is deleted (200).
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { fixtureFile, money, readValues } from "../../rig.js";
import { call, countOf, expectCode, expenseRow, gate, group, insert, lit, ok, person, requireServed, RIG_TIMEOUT_MS, seedMovement, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import type { Rig } from "./kit.js";

const GATE = gate(["addExpenseReceipt", "deleteExpenseReceipt", "getExpense", "signDeclaration"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("exph10", { fixtures: { "tms-fuel": readValues({ supplier: "Total Energies", total: money(4520), date: "2026-11-09" }) } });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

const docOf = (mv: string, source: string) => rig.sql(`SELECT d.id FROM document d JOIN pair p ON p.document_id = d.id WHERE p.movement_id = ${lit(mv)} AND d.source = ${lit(source)}`)[0]?.[0];

GATE.it("TESTS-MONEY-SPEND-010 EXP H10: the signed declaration on the €32.00 parking cannot be deleted", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const lucas = await person(rig, g.marc, "Lucas Martin", "member", [g.aurore]);
  const parking = seedMovement(rig, 12, { entityId: g.aurore, date: "2026-11-08", direction: "out", cents: 3200, counterparty: "Interparking" });
  const fuel = seedMovement(rig, 13, { entityId: g.aurore, date: "2026-11-09", direction: "out", cents: 4520, counterparty: "Total Energies" });
  const rows = [expenseRow(10, g.org, parking, lucas.personId), expenseRow(11, g.org, fuel, lucas.personId)];

  await requireServed(rig, lucas, ["getExpense", "deleteExpenseReceipt"]);
  const [parkingId, fuelId] = insert(rig, ...rows);

  await ok(rig, lucas, "addExpenseReceipt", { params: { expenseId: fuelId! }, body: { file: fixtureFile("tms-fuel") } }, "control: Lucas adds a photo receipt to his fuel");
  const photo = docOf(fuel, "photo");
  expect(photo, "control: the photo is on the fuel payment").toBeDefined();
  await ok(rig, lucas, "deleteExpenseReceipt", { params: { expenseId: fuelId!, documentId: photo! } }, "control: an ordinary receipt can be deleted");

  await ok(rig, lucas, "signDeclaration", { params: { expenseId: parkingId! }, body: { what: "Parking", purpose: "Visit to the Lumen centre", whyMissing: "The machine gave no ticket", signedName: "Lucas Martin" } }, "Lucas signs the declaration");
  const declaration = docOf(parking, "declaration");
  expect(declaration, "the signed declaration is a document of the parking payment").toBeDefined();
  const del = await call(rig, lucas, "deleteExpenseReceipt", { params: { expenseId: parkingId!, documentId: declaration! } });
  expectCode(del, "conflict", "Lucas deletes the signed declaration");
  expect(countOf(rig, `SELECT count(*) FROM document WHERE id = ${lit(declaration!)}`), "the declaration is still stored").toBe(1);
});
