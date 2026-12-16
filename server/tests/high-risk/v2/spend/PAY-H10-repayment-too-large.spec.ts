/**
 * Protects docs/spec/reimbursements.md section 9, row 10 "A repayment larger than the pay-back":
 * "Inès repays €60.00 on €46.80: `invalid`, no repayment row".
 *
 * Fails first on: the stub (listRepayments answers 501).
 * Fails on the built service if: the €60.00 request is accepted, or a repayment row of €60.00 exists.
 * Positive control: a €20.00 repayment on the same pay-back is accepted (201, one row).
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { call, countOf, expectCode, gate, group, insert, lit, ok, payBackRow, person, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import type { Rig } from "./kit.js";

const GATE = gate(["getPayBack", "listRepayments", "requestRepayment"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("payh10");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-022 PAY 10: a €60.00 repayment on a €46.80 pay-back is invalid and leaves no row", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const ines = await person(rig, g.marc, "Inès Dubois", "member", [g.aurore]);
  const pb = payBackRow(2, g.org, ines.personId, 4680, { state: "paid", approvedAt: "2026-11-13T10:00:00+01:00", paidAt: "2026-11-14T10:00:00+01:00" });

  await requireServed(rig, ines, ["listRepayments", "getPayBack"]);
  const [id] = insert(rig, pb);
  const rows = () => countOf(rig, `SELECT count(*) FROM repayment WHERE origin_id = ${lit(id!)}`);

  const tooMuch = await call(rig, ines, "requestRepayment", { body: { origin: { type: "pay_back", id }, amount: { cents: 6000, currency: "EUR" }, reason: "Paid back too much" } });
  expectCode(tooMuch, "invalid", "Inès repays €60.00 on €46.80");
  expect(rows(), "no repayment row").toBe(0);

  await ok(rig, ines, "requestRepayment", { body: { origin: { type: "pay_back", id }, amount: { cents: 2000, currency: "EUR" }, reason: "Part was personal" } }, "control: €20.00 is accepted");
  expect(rows(), "control: one repayment row").toBe(1);
});
