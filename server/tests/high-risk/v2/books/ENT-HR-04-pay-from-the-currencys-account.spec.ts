// Protects docs/spec/multi-entity.md section 9, row 4: "Money lost: a payment from the wrong currency's account".
/**
 * Row (area file): A EUR pay-back for a Léman person starts from Léman's CHF account while a EUR account exists; it must
 * use the EUR account. The paying-account rule (setPayingAccounts, {currency: iban}) is this area's; this spec drives it
 * through a EUR supplier bill of Léman, whose payment order records its from_iban (version 1 table). The pay-back path
 * uses the same rule and is driven by reimbursements.md's own checks: a disclosed substitution of the subject.
 * Fails first on: the stub service (setPayingAccounts answers 501 not_built).
 * Fails on the built service if: the order picks the entity's first or home-currency account.
 * Positive control: the order exists and goes to the bank fake once.
 */
import { expect } from "vitest";
import { freshEmail } from "../../rig.js";
import { RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, expectBuilt, expectStatus, lit, people, seedBill, seedEntity, supplierId, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["setPayingAccounts"]);

const CHF_IBAN = "CH93 0076 2011 6238 5295 7"; // published example IBAN (checksum-valid, never a real person's account)
const EUR_IBAN = "BE71 0961 2345 6769"; // published example IBAN (checksum-valid, never a real person's account)
let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("ent04");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-084 ENT-HR-04 a euro payment of Léman leaves from its euro account, never its franc account", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["setPayingAccounts"]);
  const leman = seedEntity(rig, 1, "Centre Léman", [{ iban: CHF_IBAN, bank: "kbc", label: "CHF account" }, { iban: EUR_IBAN, bank: "kbc", label: "EUR account" }], { homeCurrency: "CHF", country: "CH" });
  const { marc } = await people(rig);
  expectStatus(await callOp(rig, "setPayingAccounts", { who: marc, params: { entityId: leman }, body: { CHF: CHF_IBAN, EUR: EUR_IBAN } }), 200, "Léman pays CHF from CHF, EUR from EUR");
  const bill = seedBill(rig, { n: 1, entityId: leman, supplierId: supplierId(rig, "Papeterie Ouest"), cents: 30000, iban: "BE00 0000 0000 0118", stage: "to_approve" });
  const lead2 = await rig.invite(marc, { name: "Second Lead", email: freshEmail("ent04"), access: { role: "finance_lead", scope: { kind: "organisation" } } });
  // A supplier's first IBAN warns (new_bank_account): the approve shows the bill's own warnings, as the screen does.
  const warnings = ((await rig.call("GET", `/v1/bills/${bill}`, { token: lead2.token })).body as { warnings?: string[] }).warnings ?? [];
  expectStatus(await rig.call("POST", `/v1/bills/${bill}/approve`, { token: lead2.token, body: { warningsShown: warnings } }), 200, "approve");
  const bankBefore = rig.bankCalls.length;
  expectStatus(await rig.call("POST", `/v1/bills/${bill}/payment-order`, { token: marc.token, body: {} }), 201, "Pay with your bank");

  const from = rig.sql(`SELECT from_iban FROM payment_order WHERE bill_id = ${lit(bill)}`).map((r) => r[0]);
  expect(from.length, "control: one payment order").toBe(1);
  expect(rig.bankCalls.length - bankBefore, "control: one call to the bank").toBe(1);
  expect(from[0], "the euro payment leaves from the euro account").toBe(EUR_IBAN);
});
