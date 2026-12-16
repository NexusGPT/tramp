// Protects docs/spec/multi-entity.md section 9, row 15: "A legal figure stated as fact".
/**
 * Row (area file): A VAT check with no recoverable share set computes a figure from a code default; it must show
 * "set the recoverable share for <country>".
 * Fails first on: the stub service (runVatCheck, putCountryRules answer 501 not_built).
 * Fails on the built service if: a default share in the code fills the figure.
 * Positive control: once Belgium's share is set, the same check states a figure.
 */
import { expect } from "vitest";
import { RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, expectBuilt, expectStatus, people, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["runVatCheck", "putCountryRules"]);

const DOC = "doc_bl5512aur";
let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("ent15");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-095 ENT-HR-15 with no recoverable share set the VAT check asks for it and states no figure", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["runVatCheck", "putCountryRules"]);
  expect(rig.sql(`SELECT id FROM document WHERE id = '${DOC}'`).length, "the demo seed's Brasserie receipt").toBe(1);
  const { marc } = await people(rig);
  const a = await callOp(rig, "runVatCheck", { who: marc, params: { documentId: DOC } });
  expectStatus(a, 200, "the VAT check runs");
  expect(a.text.toLowerCase(), "it asks for Belgium's share").toMatch(/set the recoverable share for (be|belgium)/);
  expect(a.text, "no recoverable figure stated").not.toMatch(/"recoverable"\s*:\s*\{\s*"cents"\s*:\s*[1-9]/);

  expectStatus(await callOp(rig, "putCountryRules", { who: marc, params: { country: "BE" }, body: { recoverableShares: [{ category: "business_meals", basisPoints: 10000 }] } }), 200, "Marc sets Belgium's share");
  const b = await callOp(rig, "runVatCheck", { who: marc, params: { documentId: DOC } });
  expectStatus(b, 200, "the check again");
  expect(b.text.toLowerCase(), "control: with the share set, no request for it").not.toMatch(/set the recoverable share/);
});
