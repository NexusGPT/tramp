// Protects docs/spec/multi-entity.md section 9, row 1: "Money lost: a foreign amount read as euros".
/**
 * Row (area file): A bill of $1,200.00 is approved under Aurore's €500.00 threshold with one step; it must need two,
 * since it converts above €500.00 at the ECB rate of its date.
 * Fails first on: the stub service (convertAmount answers 501 not_built).
 * Fails on the built service if: the threshold compares 120000 cents with 50000 cents without the currency.
 * Positive controls: convertAmount gives $1,200.00 on 10 Nov = €1,111.11 (rate 1.08); a €400.00 bill of the same
 * supplier is paid-ready after one step.
 */
import { expect } from "vitest";
import { freshEmail } from "../../rig.js";
import { AURORE, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, expectBuilt, expectStatus, lit, people, seedBill, seedRate, supplierId, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["convertAmount"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("ent01");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-081 ENT-HR-01 a $1,200.00 bill needs two approvals under a €500.00 threshold", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["convertAmount"]);
  seedRate(rig, 1, "USD", "2026-11-10", 1_080_000);
  const sup = supplierId(rig, "Papeterie Ouest");
  const usd = seedBill(rig, { n: 1, entityId: AURORE, supplierId: sup, cents: 120000, currency: "USD", iban: "BE00 0000 0000 0118" });
  const small = seedBill(rig, { n: 2, entityId: AURORE, supplierId: sup, cents: 40000, iban: "BE00 0000 0000 0118" });
  const { marc, camille } = await people(rig);
  const lead2 = await rig.invite(marc, { name: "Second Lead", email: freshEmail("ent01"), access: { role: "finance_lead", scope: { kind: "organisation" } } });
  const stage = (id: string) => rig.sql(`SELECT stage FROM bill WHERE id = ${lit(id)}`)[0]?.[0];

  const conv = await callOp(rig, "convertAmount", { who: marc, query: { amount: JSON.stringify({ cents: 120000, currency: "USD" }), to: "EUR", date: "2026-11-10" } });
  expectStatus(conv, 200, "control: the conversion");
  expect(conv.text, "control: $1,200.00 on 10 Nov is €1,111.11").toContain("111111");

  // A supplier's first IBAN warns (new_bank_account): each approve shows the bill's own warnings, as the screen does.
  const shown = async (id: string) => ((await rig.call("GET", `/v1/bills/${id}`, { token: lead2.token })).body as { warnings?: string[] }).warnings ?? [];
  expectStatus(await rig.call("POST", `/v1/bills/${small}/approve`, { token: lead2.token, body: { warningsShown: await shown(small) } }), 200, "control: the €400.00 bill, step 1");
  expect(stage(small), "control: under the threshold one step makes it ready to pay").toBe("to_pay");
  // Step 1 goes to a person who leaves a finance lead free for step 2 (state.ts, as Delvaux: Camille, not a lead).
  expectStatus(await rig.call("POST", `/v1/bills/${usd}/approve`, { token: camille.token, body: { warningsShown: await shown(usd) } }), 200, "the $1,200.00 bill, step 1 by Camille");
  expect(stage(usd), "the $1,200.00 bill still needs its second approval").toBe("to_approve");

  // Raw cents alone decide nothing: £450.00 is under 50000 cents but €529.41 converted (two steps),
  // and $520.00 is over 50000 cents but €481.48 converted (one step).
  seedRate(rig, 2, "GBP", "2026-11-10", 850_000);
  // Today's rates (17 Nov) differ, so converting at today's rate instead of the bill's date goes red:
  // £450.00 at 0.95 is €473.68 (one step) and $520.00 at 1.00 is €520.00 (two steps).
  seedRate(rig, 3, "GBP", "2026-11-17", 950_000);
  seedRate(rig, 4, "USD", "2026-11-17", 1_000_000);
  const gbp = seedBill(rig, { n: 3, entityId: AURORE, supplierId: sup, cents: 45000, currency: "GBP", iban: "BE00 0000 0000 0118" });
  const usdSmall = seedBill(rig, { n: 4, entityId: AURORE, supplierId: sup, cents: 52000, currency: "USD", iban: "BE00 0000 0000 0118" });
  expectStatus(await rig.call("POST", `/v1/bills/${gbp}/approve`, { token: camille.token, body: { warningsShown: await shown(gbp) } }), 200, "the £450.00 bill, step 1 by Camille");
  expect(stage(gbp), "£450.00 converts above €500.00: a second approval is still needed").toBe("to_approve");
  expectStatus(await rig.call("POST", `/v1/bills/${usdSmall}/approve`, { token: lead2.token, body: { warningsShown: await shown(usdSmall) } }), 200, "the $520.00 bill, one step");
  expect(stage(usdSmall), "$520.00 converts below €500.00: one step makes it ready to pay").toBe("to_pay");
});
