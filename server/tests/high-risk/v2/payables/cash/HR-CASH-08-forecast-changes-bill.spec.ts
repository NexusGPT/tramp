/**
 * HR-CASH-08, docs/spec/cash-forecast.md section 9, row "The forecast changes a bill":
 * "After `refreshCashForecast`, the row count and every `stage` of `bill`, and the rows of `approval` and
 * `payment_order`, equal the counts before."
 *
 * Red on the stubs: refreshCashForecast answers 501 not_built.
 */
import { expect } from "vitest";
import { call, done, hr, signInMarc } from "../kit.js";

hr("HR-CASH-08", "cash-forecast.md", "The forecast changes a bill", ["refreshCashForecast"], async (rig) => {
  const marc = await signInMarc(rig);
  const snapshot = () => ({
    bills: rig.sql("SELECT id, stage FROM bill ORDER BY id"),
    approvals: rig.sql("SELECT id FROM approval ORDER BY id"),
    orders: rig.sql("SELECT id, state FROM payment_order ORDER BY id"),
  });
  const before = snapshot();
  expect(before.bills.length, "control: the seed holds bills").toBeGreaterThan(0);
  done(await call(rig, marc, "refreshCashForecast", { body: { scope: "group" } }), "refreshCashForecast", "Marc refreshes the group forecast");
  expect(snapshot(), "bills, approvals and payment orders are unchanged").toEqual(before);
});
