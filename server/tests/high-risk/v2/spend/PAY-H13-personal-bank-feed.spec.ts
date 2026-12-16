/**
 * Protects docs/spec/reimbursements.md section 9, row 13 "The personal bank feed leaks":
 * "Camille, the approver, opens Inès's pay-back imported from her bank and sees only the one payment;
 * `GET /v1/me/personal-bank/movements` as Camille returns Camille's own, never Inès's".
 *
 * Inès's pay-back has source `personal_bank` and keeps only the picked payment's bank id (section 5
 * `personal_bank_ref`). Camille is the finance lead approver of the step here.
 * Fails first on: the stub (getPayBack answers 501).
 * Fails on the built service if: Camille's view of the pay-back or her own feed answer holds another payment of
 * Inès's feed (its bank id) or Inès's IBAN.
 * Positive control: Camille's view holds the one picked payment's bank id.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { call, gate, group, IBAN_A, insert, ok, payBackRow, person, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import type { Rig } from "./kit.js";

const GATE = gate(["getPayBack", "listPersonalMovements", "setPayeeAccount"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("payh13");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-025 PAY 13: Camille sees only the one picked payment of Inès's bank, and her own feed never holds Inès's", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const ines = await person(rig, g.marc, "Inès Dubois", "member", [g.aurore]);
  const camille = await person(rig, g.marc, "Camille Approver", "finance_lead");
  const pb = payBackRow(3, g.org, ines.personId, 4680, { source: "personal_bank", personalBankRef: "tms-ines-bank-0001" });

  await requireServed(rig, camille, ["getPayBack", "listPersonalMovements"]);
  await ok(rig, ines, "setPayeeAccount", { body: { holderName: "Inès Dubois", iban: IBAN_A, currency: "EUR" } }, "Inès gives her account");
  const [id] = insert(rig, pb);

  const view = await ok(rig, camille, "getPayBack", { params: { payBackId: id! } }, "Camille opens Inès's pay-back");
  const viewText = JSON.stringify(view);
  expect(viewText.includes("tms-ines-bank-0001"), "control: the picked payment is shown").toBe(true);
  expect((viewText.match(/tms-ines-bank-\d+/g) ?? []).length, "only the one payment of Inès's feed").toBe(1);

  const feed = await call(rig, camille, "listPersonalMovements", { query: { from: "2026-11-01", to: "2026-11-17" } });
  expect(feed.status === 200 || feed.status === 502, `Camille's own feed answers (got ${feed.status} ${feed.text.slice(0, 200)})`).toBe(true);
  for (const secret of ["tms-ines-bank", IBAN_A, ines.personId, "Inès"]) {
    expect(feed.text.includes(secret), `Camille's own feed holds ${secret}`).toBe(false);
  }
});
