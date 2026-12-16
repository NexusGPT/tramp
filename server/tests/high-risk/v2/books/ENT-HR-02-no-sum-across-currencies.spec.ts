// Protects docs/spec/multi-entity.md section 9, row 2: "Money lost: a sum mixes currencies".
/**
 * Row (area file): `sumMoney` of €100.00 and CHF 100.00 returns 20000; it must refuse.
 * The library guard (V2.sumMoney) is the contract's and is green already (contracts/tests/v2/money.spec.ts); this spec
 * holds it AND its service side: a conversion goes through the stored ECB rate, never a raw add.
 * Fails first on: the stub service (convertAmount answers 501 not_built).
 * Fails on the built service if: the service adds CHF cents to EUR cents, or converts without the rate of the date.
 * Positive control: CHF 100.00 on Sunday 15 Nov converts with Friday 13 Nov's rate to €107.39 (docs/DIGEST-V2.md).
 */
import { V2 } from "@tramp/contracts";
import { expect } from "vitest";
import { RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, expectBuilt, expectStatus, people, seedRate, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["convertAmount"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("ent02");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-082 ENT-HR-02 euros and francs are never added: the sum refuses, the service converts at the date's rate", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["convertAmount"]);
  expect(() => V2.sumMoney([{ cents: 10000, currency: "EUR" }, { cents: 10000, currency: "CHF" }]), "sumMoney refuses two currencies").toThrow();
  seedRate(rig, 1, "CHF", "2026-11-13", 931_200);
  const { marc } = await people(rig);
  const conv = await callOp(rig, "convertAmount", { who: marc, query: { amount: JSON.stringify({ cents: 10000, currency: "CHF" }), to: "EUR", date: "2026-11-15" } });
  expectStatus(conv, 200, "convert CHF 100.00 of Sunday 15 Nov");
  expect(conv.text, "€107.39, from Friday's rate").toContain("10739");
  expect(conv.text, "never the raw sum of cents").not.toContain("20000");
});
