// Protects docs/spec/month-end-close.md section 9, row 10: "A CSV export runs a formula in the accountant's sheet".
/**
 * Row (area file): A counterparty `=HYPERLINK("http://x")` is written as `'=HYPERLINK(…)` in the reconciliation CSV.
 * Escaping rule (docs/DIGEST-V2.md): a cell starting with =, +, -, @, tab or CR gets a leading apostrophe (V2.csvCell).
 * The CSV is dashboards.md's exportTable with table key `reconciliation_lines` (CLOSE-25).
 * Fails first on: the stub service (refreshReconciliation, exportTable answer 501 not_built).
 * Fails on the built service if: any cell of the file begins with = (raw, or after the CSV quote).
 * Positive control: the file holds the payment's row (the HYPERLINK text is there, escaped).
 */
import { expect } from "vitest";
import { AURORE, AURORE_IBAN, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, expectBuilt, expectStatus, people, seedMovement, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["refreshReconciliation", "exportTable"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("close10");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-050 CLOSE-HR-10 a formula in a counterparty is written with a leading apostrophe in the reconciliation CSV", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["refreshReconciliation", "exportTable"]);
  seedMovement(rig, { n: 1, entityId: AURORE, iban: AURORE_IBAN, date: "2026-10-20", cents: 1999, counterparty: '=HYPERLINK("http://x")' });
  const { marc } = await people(rig);
  const rec = await callOp(rig, "refreshReconciliation", { who: marc, body: { entityId: AURORE, month: "2026-10", bankAccountIban: AURORE_IBAN } });
  expectStatus(rec, 200, "refresh Aurore October");
  const reconciliationId = (rec.body as { id?: string; reconciliationId?: string }).reconciliationId ?? (rec.body as { id?: string }).id;

  const exp = await callOp(rig, "exportTable", { who: marc, params: { tableKey: "reconciliation_lines" }, body: { format: "csv", filters: { reconciliationId, entityId: AURORE, month: "2026-10" } } });
  expectStatus(exp, 200, "Marc downloads the reconciliation CSV");
  let csv = exp.text;
  const link = JSON.stringify(exp.body).match(/"(https?:\/\/[^"]+|\/v1\/[^"]+)"/)?.[1];
  if (link && !csv.includes("HYPERLINK")) csv = (await rig.call("GET", link.replace(/^https?:\/\/[^/]+/, ""))).text;

  expect(csv, "control: the payment's row is in the file").toContain("HYPERLINK");
  expect(csv, "the cell starts with an apostrophe").toMatch(/(^|[,;"])'=HYPERLINK\(/m);
  const cells = csv.split(/\r?\n/).flatMap((line) => line.split(/[,;]/)).map((c) => c.replace(/^"/, ""));
  expect(cells.filter((c) => /^[=+\-@\t\r]/.test(c) && !/^-?\d/.test(c)), "no cell begins with a formula character").toEqual([]);
});
