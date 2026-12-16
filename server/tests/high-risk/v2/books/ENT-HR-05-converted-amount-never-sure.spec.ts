// Protects docs/spec/multi-entity.md section 9, row 5: "Money lost: a foreign invoice sure-paired on a converted amount".
/**
 * Row (area file): A €222.38 movement with no original amount sure-pairs a $240.17 invoice (exactly €222.38 at 1.08); it must stay uncertain.
 * Fails first on: the stub service (convertAmount answers 501 not_built).
 * Fails on the built service if: the check converts the invoice and calls equal totals a match.
 * Positive control: a €222.38 invoice on the same payment is a match.
 */
import { expect } from "vitest";
import { fixtureFile, readValues } from "../../rig.js";
import { AURORE, AURORE_IBAN, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, countOf, eur, expectBuilt, expectStatus, lit, people, seedMovement, seedRate, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["convertAmount"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("ent05", {
    fixtures: {
      "ent05-usd": readValues({ supplier: "Figma Inc.", total: { cents: 24017, currency: "USD" } as unknown as ReturnType<typeof eur>, date: "2026-11-12", reference: "FIG-2026-1112" }),
      "ent05-eur": readValues({ supplier: "Figma Inc.", total: eur(22238), date: "2026-11-12", reference: "FIG-2026-1112" }),
    },
  });
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-085 ENT-HR-05 a $240.17 invoice against a €222.38 payment with no original amount stays uncertain", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["convertAmount"]);
  // $240.17 at 1.08 converts to exactly €222.38: a check that converts and compares would call it a match.
  seedRate(rig, 1, "USD", "2026-11-12", 1_080_000);
  const mv = seedMovement(rig, { n: 1, entityId: AURORE, iban: AURORE_IBAN, date: "2026-11-12", cents: 22238, counterparty: "Figma Inc.", reference: "FIG-2026-1112" });
  const { camille } = await people(rig);

  const usd = await rig.call("POST", `/v1/movements/${mv}/documents`, { token: camille.token, body: { source: "photo", file: fixtureFile("ent05-usd") } });
  expectStatus(usd, 201, "Camille photographs the $240.17 invoice");
  expect((usd.body as { check: { verdict: string } }).check.verdict, "a converted amount is never a match").not.toBe("match");
  // A sure pair is written by the matching job, never by addDocument: svc-entities' MATCH-1 runs the job on this case.

  const eurDoc = await rig.call("POST", `/v1/movements/${mv}/documents`, { token: camille.token, body: { source: "photo", file: fixtureFile("ent05-eur") } });
  expectStatus(eurDoc, 201, "control: the €222.38 invoice");
  expect((eurDoc.body as { check: { verdict: string } }).check.verdict, "control: the euro invoice is a match").toBe("match");
});
