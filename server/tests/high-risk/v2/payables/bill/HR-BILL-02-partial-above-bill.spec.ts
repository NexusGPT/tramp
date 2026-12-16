/**
 * HR-BILL-02, docs/spec/bill-pay.md section 9, row "Partial payments above the bill":
 * "Parts of €1,000.00 and €92.19 on the €1,092.18 bill answer `invalid`."
 * createPaymentOrder (extended): parts (at most 20: amount, date); `invalid` when the sum is above the amount to pay.
 *
 * Red on the stubs: version 1's strict body refuses `parts` for both calls, so the positive control (parts that add
 * up to €1,092.18) answers 400 instead of 201. The gate waits for v2-bills-pay, the part that extends this request.
 * Fails on a built service if: parts are not summed against the amount to pay, or a refused call leaves an order or
 * a bank call behind.
 */
import { expect } from "vitest";
import { count, call, done, hr, lit, money, refused, SEED, signInMarc } from "../kit.js";

hr("HR-BILL-02", "bill-pay.md", "Partial payments above the bill", ["createPaymentOrder", "v2-bills-pay"], async (rig) => {
  const marc = await signInMarc(rig);
  const billId = SEED.bill.elec;
  const orders = () => count(rig, `SELECT count(*) FROM payment_order WHERE bill_id = ${lit(billId)}`);
  const pay = (parts: Array<{ cents: number; date: string }>) =>
    call(rig, marc, "createPaymentOrder", { params: { billId }, body: { parts: parts.map((p) => ({ amount: money(p.cents), date: p.date })), instant: false, tellSupplier: false } });

  const over = await pay([{ cents: 100000, date: "2026-11-20" }, { cents: 9219, date: "2026-12-04" }]);
  refused(over, "invalid", "parts of €1,000.00 and €92.19 on the €1,092.18 bill");
  expect(orders(), "no payment order for the refused parts").toBe(0);
  expect(rig.bankCalls.length, "no bank call for the refused parts").toBe(0);

  const exact = await pay([{ cents: 100000, date: "2026-11-20" }, { cents: 9218, date: "2026-12-04" }]);
  done(exact, "createPaymentOrder", "control: parts of €1,000.00 and €92.18 add up to the bill");
  expect(orders(), "control: two orders, one per part").toBe(2);
});
