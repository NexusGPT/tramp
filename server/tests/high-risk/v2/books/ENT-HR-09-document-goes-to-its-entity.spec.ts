// Protects docs/spec/multi-entity.md section 9, row 9: "Wrong person's data: a document for another entity".
/**
 * Row (area file): An invoice to Lumen found in Aurore's mailbox appears in Camille's To do; it must go only to Lumen's
 * people. Arrangement: a mailbox document of Aurore whose read names Lumen as the buyer (the reader's buyer field of
 * this area); the area's jobs route it.
 * Fails first on: the stub service (listEntities answers 501 not_built).
 * Fails on the built service if: a mailbox document stays with the mailbox's entity whatever buyer it names.
 * Positive control: Sofia (Lumen) sees the document in her To do.
 */
import { expect } from "vitest";
import { AURORE, DEMO_TODAY, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, eur, expectBuilt, expectStatus, laneId, people, runAreaJobs, seedStore, textOf, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["listEntities"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("ent09");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-089 ENT-HR-09 an invoice to Lumen found in Aurore's mailbox reaches Lumen's To do, never Camille's", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["listEntities"]);
  const doc = laneId("doc", 1);
  seedStore(rig, "document", {
    id: doc, entityId: AURORE, source: "mailbox", fileName: "IW-311.pdf", contentType: "application/pdf", fileKey: `tests/books/${doc}.pdf`, createdBy: null, createdAt: "2026-11-16T07:40:00+01:00",
    read: { supplier: "Imprimerie Wallonne", invoiceNumber: "F-2026-311", total: eur(41800), vat: null, date: "2026-11-02", dueOn: "2026-12-02", reference: null, iban: null, buyer: "Centre Lumen", confidence: { supplier: 0.98, total: 0.98, date: 0.98, reference: 0.5 } },
  });
  const { camille, sofia } = await people(rig);
  await runAreaJobs(rig, "entities", { today: DEMO_TODAY, now: `${DEMO_TODAY}T08:00:00+01:00` });

  const hers = await rig.call("GET", "/v1/todo", { token: sofia.token });
  expectStatus(hers, 200, "Sofia's To do");
  expect(textOf(hers.body), "control: the Lumen invoice reaches Lumen's people").toContain(doc);
  const camilles = await rig.call("GET", "/v1/todo", { token: camille.token });
  expectStatus(camilles, 200, "Camille's To do");
  expect(textOf(camilles.body), "the invoice to Lumen is not in Camille's To do").not.toContain(doc);
});
