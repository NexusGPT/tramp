// Protects docs/spec/multi-entity.md section 9, row 3: "Money lost: JPY read with two decimals".
/**
 * Row (area file): ¥12,000 stored as 12000 shows "¥120.00"; it must show "¥12,000". Money rule: cents are whole minor
 * units of the currency (ISO 4217 exponent: JPY 0).
 * Fails first on: the stub service (convertAmount answers 501 not_built).
 * Fails on the built service if: the service divides yen by 100 before converting (¥120.00 → €0.74).
 * Positive controls: V2.formatMoney shows ¥12,000 with no decimals; ¥12,000 at 162.50 yen per euro is €73.85.
 */
import { V2 } from "@tramp/contracts";
import { expect } from "vitest";
import { RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, expectBuilt, expectStatus, people, seedRate, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["convertAmount"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("ent03");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-083 ENT-HR-03 ¥12,000 stays twelve thousand yen in display and in conversion", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["convertAmount"]);
  const shown = V2.formatMoney({ cents: 12000, currency: "JPY" }, "en-GB");
  expect(shown.replace(/\s/g, ""), "control: the formatter shows ¥12,000").toMatch(/12,000/);
  expect(shown, "no decimals").not.toMatch(/120\.00|\.00/);

  seedRate(rig, 1, "JPY", "2026-11-12", 162_500_000);
  const { marc } = await people(rig);
  const conv = await callOp(rig, "convertAmount", { who: marc, query: { amount: JSON.stringify({ cents: 12000, currency: "JPY" }), to: "EUR", date: "2026-11-12" } });
  expectStatus(conv, 200, "convert ¥12,000");
  expect(conv.text, "€73.85 (12000 / 162.5, half up)").toContain("7385");
  expect(conv.text, "never €0.74 (yen read with two decimals)").not.toMatch(/"cents":\s*74\b/);
});
