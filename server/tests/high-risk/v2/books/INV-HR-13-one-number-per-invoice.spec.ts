// Protects docs/spec/receivables.md section 9, row 13: "Two invoices with one number".
/**
 * Row (area file): Two finalises in parallel at Aurore get AUR-2026-0042 and AUR-2026-0043. INV-10: the next number of
 * the prefix is given at finalise, in the same transaction as the series.
 * Fails first on: the stub service (reviewInvoice, sendInvoice answer 501 not_built).
 * Fails on the built service if: both read next_number 42 before either writes.
 * Positive control: both finalises answer 200.
 */
import { expect } from "vitest";
import { RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, arrangeCustomer, arrangeDraft, arrangeInvoicing, booksRig, callOp, expectBuilt, expectStatus, invoiceRow, people, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["reviewInvoice", "sendInvoice"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("inv13");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-073 INV-HR-13 two finalises at the same moment get AUR-2026-0042 and AUR-2026-0043", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["reviewInvoice", "sendInvoice"]);
  const { marc } = await people(rig);
  await arrangeInvoicing(rig, marc);
  const dufour = await arrangeCustomer(rig, marc, "Cabinet Dufour SRL");
  const ids = [await arrangeDraft(rig, marc, dufour), await arrangeDraft(rig, marc, dufour, 50000)];
  const tokens: string[] = [];
  for (const invoiceId of ids) {
    const r = await callOp(rig, "reviewInvoice", { who: marc, params: { invoiceId } });
    expectStatus(r, 200, "review");
    tokens.push((r.body as { tapToken: string }).tapToken);
  }
  const answers = await Promise.all(ids.map((invoiceId, i) => callOp(rig, "sendInvoice", { who: marc, params: { invoiceId }, body: { tapToken: tokens[i], mode: "finalise_only", to: [], cc: [], subject: "Invoice", body: "" } })));
  for (const a of answers) expectStatus(a, 200, "control: each finalise goes through");
  expect(ids.map((id) => invoiceRow(rig, id).number).sort(), "two different numbers, in order").toEqual(["AUR-2026-0042", "AUR-2026-0043"]);
});
