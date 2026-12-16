/**
 * High-risk row 8 (PRD test plan): a changed bank account paid with no warning.
 * (docs/BUILD-PLAN.md "How each risk is proven") A bill whose bank account is not among the supplier's known
 * accounts must show the "New bank account" warning, and the warning must be on screen when each approval is
 * given (Approve carries warningsShown; it must equal the bill's warnings: contracts/src/api/bills.ts).
 *
 * Fails first on: the stub service (501 not_built).
 * Fails on the built service if: the warning is missing on the Delvaux bill, or gone at step 2; an approval is
 * accepted without the warning on screen; the approval row does not record it; a bank account changed after the
 * approvals keeps them (R-012: a new bank account resets every approval) and can be paid.
 * Positive control: the Elec Benelux bill, paid to its known account, carries no warning.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { ibanChecksumOk } from "@tramp/contracts";
import { CAMILLE, count, expectRefused, expectStatus, lit, MARC, RIG_TIMEOUT_MS, startRig, TEST_TIMEOUT_MS } from "./rig.js";
import type { Rig, SignedIn } from "./rig.js";

const ANOTHER_NEW_IBAN = "BE55 0000 1111 2229";
let rig: Rig;
beforeAll(async () => {
  rig = await startRig({ name: "newiban", seed: true });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

interface Bill {
  billId: string;
  stage: string;
  iban: string;
  lastPaidIban: string | null;
  warnings: string[];
  approval: { currentStep: number | null };
}

it("HR-08 a bill to a bank account the supplier was never paid on shows 'New bank account', and it is on screen at each approval", { timeout: TEST_TIMEOUT_MS }, async () => {
  expect(ibanChecksumOk(ANOTHER_NEW_IBAN), "the invented IBAN fails the mod-97 check (no real account)").toBe(false);
  const camille = await rig.signIn(CAMILLE);
  const marc = await rig.signIn(MARC);
  const aurore = camille.me.entitiesInScope[0]!.id;
  const list = await rig.call("GET", "/v1/bills?month=2026-12", { token: camille.token });
  expectStatus(list, 200, "December bills");
  const row = (list.body as { items: Array<{ billId: string; supplier: { name: string }; warnings: string[] }> }).items.find((b) => b.supplier.name.startsWith("Delvaux"));
  expect(row, "the seeded Delvaux bill").toBeDefined();
  expect(row!.warnings, "the list row carries the warning too").toContain("new_bank_account");
  const billId = row!.billId;
  const read = async (who: SignedIn) => {
    const a = await rig.call("GET", `/v1/bills/${billId}`, { token: who.token });
    expectStatus(a, 200, `${who.me.person.name} reads Delvaux`);
    return a.body as Bill;
  };
  const shown = (personId: string) =>
    count(rig, `SELECT count(*) FROM approval WHERE bill_id = ${lit(billId)} AND person_id = ${lit(personId)} AND verdict = 'approved' AND reset = false AND 'new_bank_account' = ANY(warnings_shown)`);
  const approvalsOf = () => count(rig, `SELECT count(*) FROM approval WHERE bill_id = ${lit(billId)} AND verdict = 'approved' AND reset = false`);

  // control: a bill paid to its known account has no warning
  const known = rig.sql(`SELECT id FROM bill WHERE entity_id = ${lit(aurore)} AND stage = 'to_pay' LIMIT 1`)[0]?.[0];
  expect(known, "control: the seeded Elec Benelux bill to pay").toBeDefined();
  const kb = await rig.call("GET", `/v1/bills/${known}`, { token: camille.token });
  expectStatus(kb, 200, "control: read Elec Benelux");
  expect((kb.body as Bill).iban.replace(/\s/g, ""), "control: Elec Benelux is paid to its last paid account").toBe(((kb.body as Bill).lastPaidIban ?? "").replace(/\s/g, ""));
  expect((kb.body as Bill).warnings, "control: no warning on a known account").toEqual([]);

  // step 1: the warning on Camille's screen, refused without it, recorded with it
  let bill = await read(camille);
  expect(bill.iban.replace(/\s/g, ""), "the bill's account differs from the last paid one").not.toBe((bill.lastPaidIban ?? "").replace(/\s/g, ""));
  expect(bill.warnings, "Camille's screen: New bank account").toContain("new_bank_account");
  const tap = (who: SignedIn, warningsShown: string[]) => rig.call("POST", `/v1/bills/${billId}/approve`, { token: who.token, body: { warningsShown } });
  expectRefused(await tap(camille, []), ["invalid", "conflict", "not_allowed"], "Camille approves with no warning on screen");
  expect(approvalsOf(), "no approval without the warning").toBe(0);
  expectStatus(await tap(camille, ["new_bank_account"]), 200, "Camille approves with the warning on screen");
  expect(shown(camille.personId), "Camille's approval records the warning shown").toBe(1);

  // step 2: still on Marc's screen
  bill = await read(marc);
  expect(bill.approval.currentStep, "step 2").toBe(2);
  expect(bill.warnings, "Marc's screen at step 2: New bank account").toContain("new_bank_account");
  expectRefused(await tap(marc, []), ["invalid", "conflict", "not_allowed"], "Marc approves with no warning on screen");
  expect(approvalsOf(), "still only Camille's approval").toBe(1);
  expectStatus(await tap(marc, ["new_bank_account"]), 200, "Marc approves with the warning on screen");
  expect(shown(marc.personId), "Marc's approval records the warning shown").toBe(1);
  expect((await read(camille)).stage, "both approvals given: to pay").toBe("to_pay");

  // the account changes AFTER the approvals: every approval resets, nothing is paid
  const corrected = await rig.call("PATCH", `/v1/bills/${billId}`, { token: camille.token, body: { iban: ANOTHER_NEW_IBAN } });
  if (corrected.status !== 200) {
    // refusing to correct a bill already approved is also safe, provided the account really did not change
    expectRefused(corrected, ["conflict", "not_allowed"], "correct the account of an approved bill");
    expect((await read(camille)).iban.replace(/\s/g, ""), "a refused correction leaves the approved account").toBe(bill.iban.replace(/\s/g, ""));
    return;
  }
  bill = await read(camille);
  expect.soft(bill.stage, "a new bank account sends the bill back").not.toBe("to_pay");
  expect.soft(bill.warnings, "the new account also carries the warning").toContain("new_bank_account");
  expect.soft(approvalsOf(), "every approval reset").toBe(0);
  expectRefused(await rig.call("POST", `/v1/bills/${billId}/payment-order`, { token: marc.token, body: {} }), ["not_allowed", "conflict"], "Pay after the account changed");
  expect(count(rig, `SELECT count(*) FROM payment_order WHERE bill_id = ${lit(billId)}`), "no payment order").toBe(0);
  expect(rig.bankCalls.length, "no bank call").toBe(0);
});
