/**
 * HR-SUP-04, docs/spec/vendors.md section 9, row "A held supplier is paid":
 * "`createPaymentOrder` on a bill of a supplier `on_hold` answers `not_allowed` and makes no bank call."
 *
 * Red on the stubs: holdSupplier answers 501 not_built.
 * Fails on a built service if: Pay reads only the bill's stage, not its supplier's hold.
 * Positive control: after releaseSupplier the same Pay answers 201 with one bank call.
 */
import { expect } from "vitest";
import { bankCallsTo, call, count, done, hr, lit, refused, SEED, signInMarc } from "../kit.js";

hr("HR-SUP-04", "vendors.md", "A held supplier is paid", ["holdSupplier", "releaseSupplier"], async (rig) => {
  const marc = await signInMarc(rig);
  done(await call(rig, marc, "holdSupplier", { params: { supplierId: SEED.supplier.elec }, body: { reason: "HR-SUP-04: dispute on the November reading" } }), "holdSupplier", "Marc holds Elec Benelux");
  const pay = () => call(rig, marc, "createPaymentOrder", { params: { billId: SEED.bill.elec }, body: {} });
  refused(await pay(), "not_allowed", "Pay on the approved Elec Benelux bill while its supplier is on hold");
  expect(bankCallsTo(rig, SEED.iban.elecBenelux), "no bank call").toBe(0);
  expect(count(rig, `SELECT count(*) FROM payment_order WHERE bill_id = ${lit(SEED.bill.elec)}`), "no payment order").toBe(0);
  done(await call(rig, marc, "releaseSupplier", { params: { supplierId: SEED.supplier.elec } }), "releaseSupplier", "control: Marc releases Elec Benelux");
  done(await pay(), "createPaymentOrder", "control: Pay works once released");
  expect(bankCallsTo(rig, SEED.iban.elecBenelux), "control: one bank call").toBe(1);
});
