// Protects docs/spec/multi-entity.md section 9, row 13: "Records lost: half an import".
/**
 * Row (area file): A 3-row import with row 2 invalid saves rows 1 and 3; it must save none.
 * Fails first on: the stub service (startEntityImport, confirmEntityImport answer 501 not_built).
 * Fails on the built service if: the confirm writes row by row outside one transaction.
 * Positive control: once row 2 is corrected, the same import saves all 3.
 */
import { expect } from "vitest";
import { ORG, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, countOf, expectBuilt, expectStatus, people, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["startEntityImport", "updateEntityImport", "confirmEntityImport"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("ent13");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

const csvOf = (row2: string) => ["name,country,home_currency,iban", "Centre Alpha,BE,EUR,BE00 0000 0000 0701", row2, "Centre Gamma,BE,EUR,BE00 0000 0000 0703"].join("\n");

gate.it("TESTS-MONEY-BOOKS-093 ENT-HR-13 an import with one invalid row saves no row", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["startEntityImport", "updateEntityImport", "confirmEntityImport"]);
  const { marc } = await people(rig);
  const entities = () => countOf(rig, `SELECT count(*) FROM entity WHERE organisation_id = '${ORG}'`);
  const before = entities();
  const file = (text: string) => ({ fileName: "entities.csv", contentType: "text/csv", contentBase64: Buffer.from(text, "utf8").toString("base64") });

  const started = await callOp(rig, "startEntityImport", { who: marc, body: { source: "sheet", files: [file(csvOf("Centre Beta,BE,XXX,"))] } });
  expectStatus(started, 201, "Marc starts the import");
  const importId = (started.body as { id: string }).id;
  const confirm = await callOp(rig, "confirmEntityImport", { who: marc, params: { importId } });
  expect(confirm.status, `a confirm with an invalid row must be refused as invalid, answered ${confirm.status} ${confirm.text.slice(0, 200)}`).toBe(400);
  expect(confirm.text, "the refusal names the row").toContain("row 2");
  expect(entities(), "no row saved").toBe(before);

  expectStatus(await callOp(rig, "updateEntityImport", { who: marc, params: { importId }, body: { rows: [{ index: 2, name: "Centre Beta", country: "BE", homeCurrency: "EUR", iban: "BE00 0000 0000 0702" }] } }), 200, "Marc corrects row 2");
  expectStatus(await callOp(rig, "confirmEntityImport", { who: marc, params: { importId } }), 200, "control: the corrected import");
  expect(entities(), "control: all 3 saved").toBe(before + 3);
});
