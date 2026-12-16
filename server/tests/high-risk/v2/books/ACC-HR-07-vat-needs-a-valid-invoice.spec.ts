// Protects docs/spec/accounting-coding.md section 9, row 7: "VAT claimed back with no valid invoice (fine risk)".
/**
 * Row (area file): A Belgian receipt without the supplier's VAT number shows recoverable €18.03; must show €0.00 and
 * "Not compliant". Rules A12 and 5.8: the tax check of a coding and its document; recoverable only when compliant.
 * Fails first on: the stub service (getCoding answers 501 not_built).
 * Fails on the built service if: the recoverable VAT is computed from the VAT line alone, before the check.
 * Positive control: the VAT line itself is read (vat_paid = €18.03), so the zero is the check's verdict, not a missed read.
 * Path: the receipt arrives the version 1 way (add a document to the payment, then Match and close); the reader port
 * of the rig returns a receipt with a VAT line and no supplier VAT number (ReadValues has none).
 */
import { expect } from "vitest";
import { fixtureFile } from "../../rig.js";
import { AURORE, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, eur, expectBuilt, expectStatus, moneyOf, movementFacts, people, seedCoding, seedLedgerField, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";
import { readValues } from "../../rig.js";

const gate = booksGate(["getCoding"]);

const MV_STUDIO_QUARTZ = "mv_sq20261116";
let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("acc07", {
    fixtures: { "acc07-receipt": readValues({ supplier: "Studio Quartz Architecture & Intérieur", total: eur(66751), vat: eur(1803), date: "2026-11-16", reference: null }) },
  });
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-007 ACC-HR-07 a Belgian receipt with no supplier VAT number recovers €0.00 and is Not compliant", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["getCoding"]);
  seedLedgerField(rig);
  const facts = movementFacts(rig, MV_STUDIO_QUARTZ);
  expect(facts.cents, "the demo seed's Studio Quartz payment").toBe(66751);
  const coding = seedCoding(rig, { n: 1, entityId: AURORE, subjectId: MV_STUDIO_QUARTZ });
  const { camille } = await people(rig);

  const added = await rig.call("POST", `/v1/movements/${MV_STUDIO_QUARTZ}/documents`, { token: camille.token, body: { source: "photo", file: fixtureFile("acc07-receipt") } });
  expectStatus(added, 200, "Camille photographs the receipt");
  const documentId = (added.body as { document: { id: string } }).document.id;
  expectStatus(await rig.call("POST", `/v1/movements/${MV_STUDIO_QUARTZ}/match`, { token: camille.token, body: { documentId, acceptDifferences: [] } }), 200, "Match and close");

  const read = await callOp(rig, "getCoding", { who: camille, params: { codingId: coding.codingId } });
  expectStatus(read, 200, "Camille reads the coding");
  expect(JSON.stringify(read.body), "the tax check says Not compliant").toContain("not_compliant");
  expect(moneyOf(rig, "coding", coding.codingId, "vatPaid"), "control: the VAT line of €18.03 was read").toEqual({ cents: 1803, currency: "EUR" });
  expect(moneyOf(rig, "coding", coding.codingId, "vatRecoverable"), "recoverable VAT must be €0.00").toEqual({ cents: 0, currency: "EUR" });
});
