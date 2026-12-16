// Protects docs/spec/receivables.md section 9, row 4: "Money in tied to the wrong invoice".
/**
 * Row (area file): A €1,210.01 movement with `+++202/6004/20023+++` gives a suggestion, never an application; a
 * movement with `+++202/6004/20024+++` (wrong check digits) gives no application. INV-20: a valid structured
 * reference equal to an open invoice's, with an amount at most its open amount, is applied; else a suggestion.
 * The invoice's own reference is read from the store (the demo value of the row is AUR-2026-0042's).
 * Fails first on: the stub service (sendInvoice, listMoneyIn answer 501 not_built).
 * Fails on the built service if: an amount above the open amount applies, or the check digits are not verified.
 * Positive control: €1,210.00 with the right reference is applied (and pays the invoice).
 */
import { expect } from "vitest";
import { AURORE, AURORE_IBAN, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, arrangeCustomer, arrangeDraft, arrangeInvoicing, booksRig, callOp, expectBuilt, expectStatus, invoiceRow, lit, people, reviewAndSend, runAreaJobs, seedMovement, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["sendInvoice", "listMoneyIn"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("inv04");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

/** The same 12 digits with the last check digit changed: a wrong reference. */
function wrongCheck(ref: string): string {
  return ref.replace(/(\d)(\D*)$/, (_m, d: string, tail: string) => `${(Number(d) + 1) % 10}${tail}`);
}

gate.it("TESTS-MONEY-BOOKS-064 INV-HR-04 one cent above the open amount suggests; wrong check digits apply nothing", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["sendInvoice", "listMoneyIn"]);
  const { marc } = await people(rig);
  await arrangeInvoicing(rig, marc);
  const inv = await arrangeDraft(rig, marc, await arrangeCustomer(rig, marc, "Cabinet Dufour SRL"));
  expectStatus(await reviewAndSend(rig, marc, inv, "finalise_only"), 200, "finalise");
  const ref = invoiceRow(rig, inv).reference;
  expect(ref, "the finalised invoice has a structured reference").toMatch(/\d{3}\D?\d{4}\D?\d{5}/);
  const applied = () => rig.sql(`SELECT state FROM payment_application WHERE invoice_id = ${lit(inv)}`).map((r) => r[0]);

  seedMovement(rig, { n: 1, entityId: AURORE, iban: AURORE_IBAN, date: "2026-11-20", cents: 121001, counterparty: "Cabinet Dufour SRL", direction: "in", reference: ref });
  seedMovement(rig, { n: 2, entityId: AURORE, iban: AURORE_IBAN, date: "2026-11-21", cents: 121000, counterparty: "Cabinet Dufour SRL", direction: "in", reference: wrongCheck(ref) });
  await runAreaJobs(rig, "invoices", { today: "2026-11-21", now: "2026-11-21T08:00:00+01:00" });
  expect(applied(), "one cent too much: a suggestion only").toContain("suggested");
  expect(applied().filter((s) => s === "applied"), "no application from either movement").toEqual([]);
  expect(invoiceRow(rig, inv).open, "the invoice stays open for 1210.00").toBe(121000);

  seedMovement(rig, { n: 3, entityId: AURORE, iban: AURORE_IBAN, date: "2026-11-22", cents: 121000, counterparty: "Cabinet Dufour SRL", direction: "in", reference: ref });
  await runAreaJobs(rig, "invoices", { today: "2026-11-22", now: "2026-11-22T08:00:00+01:00" });
  expect(applied(), "control: the exact amount with the right reference is applied").toContain("applied");
});
