// Protects docs/spec/receivables.md section 9, row 5: "Money of one entity applied in another".
/**
 * Row (area file): A €605.00 movement on Lumen's account with Aurore's reference `+++202/6003/80011+++` leaves
 * AUR-2026-0038 open.
 * Fails first on: the stub service (sendInvoice answers 501 not_built).
 * Fails on the built service if: the reference lookup searches the organisation's invoices, not the movement's entity's.
 * Positive control: the same movement on Aurore's account is applied.
 */
import { expect } from "vitest";
import { AURORE, AURORE_IBAN, LUMEN, LUMEN_IBAN, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, arrangeCustomer, arrangeDraft, arrangeInvoicing, booksRig, expectBuilt, expectStatus, invoiceRow, lit, people, reviewAndSend, runAreaJobs, seedMovement, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["sendInvoice"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("inv05");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-065 INV-HR-05 Lumen's money carrying Aurore's reference leaves the Aurore invoice open", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["sendInvoice"]);
  const { marc } = await people(rig);
  await arrangeInvoicing(rig, marc);
  const inv = await arrangeDraft(rig, marc, await arrangeCustomer(rig, marc, "Atelier Verhaegen SRL"), 50000);
  expectStatus(await reviewAndSend(rig, marc, inv, "finalise_only"), 200, "finalise the €605.00 invoice");
  const ref = invoiceRow(rig, inv).reference;
  const applied = () => rig.sql(`SELECT state FROM payment_application WHERE invoice_id = ${lit(inv)} AND state = 'applied'`).length;

  seedMovement(rig, { n: 1, entityId: LUMEN, iban: LUMEN_IBAN, date: "2026-11-20", cents: 60500, counterparty: "Atelier Verhaegen SRL", direction: "in", reference: ref });
  await runAreaJobs(rig, "invoices", { today: "2026-11-20", now: "2026-11-20T08:00:00+01:00" });
  expect(applied(), "no application from Lumen's account").toBe(0);
  expect(invoiceRow(rig, inv).state, "the Aurore invoice stays open").toBe("open");
  expect(invoiceRow(rig, inv).open, "for its full €605.00").toBe(60500);

  seedMovement(rig, { n: 2, entityId: AURORE, iban: AURORE_IBAN, date: "2026-11-21", cents: 60500, counterparty: "Atelier Verhaegen SRL", direction: "in", reference: ref });
  await runAreaJobs(rig, "invoices", { today: "2026-11-21", now: "2026-11-21T08:00:00+01:00" });
  expect(applied(), "control: the same money on Aurore's account is applied").toBe(1);
});
