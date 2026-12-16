// Protects docs/spec/accounting-sync.md section 9, row 8: "A fraudulent IBAN arrives through the software".
/**
 * Row (area file): An IBAN changed in Odoo for Delvaux Transport must not reach the supplier's known accounts without a
 * finance lead's Accept, with review switched off. Rule: "A bank account change from the software always waits for
 * review" whatever REVIEW_SUPPLIER_CHANGES says; SYNC-10 writes a pending supplier_change (source accounting).
 * Fails first on: the stub service (refreshAccountingFields answers 501 not_built).
 * Fails on the built service if: the refresh writes the new IBAN to known_ibans or an approved supplier_bank_account.
 * Positive controls: with review off, the e-mail change of the same refresh flows in at once (the refresh ran); the IBAN
 * change is a pending supplier_change.
 * Drives: the accounting port's fake (setRemoteSupplier): a handback until it exposes it.
 */
import { expect } from "vitest";
import { AURORE, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, countOf, delvauxId, expectBuilt, expectStatus, lit, people, portDo, seedOdooConnection, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["refreshAccountingFields"]);

const NEW_IBAN = "BE00 0000 0000 7731";
let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("sync08");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-028 SYNC-HR-08 a new IBAN read from Odoo waits for a finance lead even with review off", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["refreshAccountingFields"]);
  const con = seedOdooConnection(rig, 1, AURORE, "1");
  const delvaux = delvauxId(rig);
  const { marc } = await people(rig);
  const known = () => rig.sql(`SELECT array_to_string(known_ibans, '|'), coalesce(email, '') FROM supplier WHERE id = ${lit(delvaux)}`)[0]!;
  expect(known()[0], "the new IBAN is not known before").not.toContain(NEW_IBAN);

  await portDo(rig, "accounting", "setRemoteSupplier", { connectionId: con, name: "Delvaux Transport", iban: NEW_IBAN, email: "compta@delvaux-transport.example" });
  expectStatus(await callOp(rig, "refreshAccountingFields", { who: marc, params: { connectionId: con } }), 200, "Marc refreshes from Odoo");

  expect(known()[1], "control: with review off the e-mail change flowed in").toBe("compta@delvaux-transport.example");
  expect(known()[0], "the new IBAN must not be a known account").not.toContain(NEW_IBAN);
  expect(countOf(rig, `SELECT count(*) FROM supplier_bank_account WHERE supplier_id = ${lit(delvaux)} AND iban = '${NEW_IBAN}' AND state IN ('approved', 'known')`), "no approved bank account").toBe(0);
  expect(countOf(rig, `SELECT count(*) FROM supplier_change WHERE supplier_id = ${lit(delvaux)} AND source = 'accounting' AND state = 'pending'`), "the IBAN change waits as a pending supplier change").toBeGreaterThan(0);
});
