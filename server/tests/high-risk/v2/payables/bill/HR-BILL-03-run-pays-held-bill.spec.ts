/**
 * HR-BILL-03, docs/spec/bill-pay.md section 9, row "Grouped transfer pays a held bill":
 * "Delvaux on hold: a run with two Delvaux bills makes no transfer including either."
 * Section 6: createPaymentRun answers `conflict` (held or already in a run). The supplier hold is vendors.md SUP-32.
 *
 * Red on the stubs: holdSupplier answers 501 not_built.
 * Fails on a built service if: a run takes a bill of a held supplier, or its release calls the bank for it.
 * Positive control: once Delvaux is released, the same run is created.
 */
import { expect } from "vitest";
import { addBill, approveV1, bankCallsTo, call, count, done, hr, lit, money, readValues, refused, SEED, signInCamille, signInMarc } from "../kit.js";

hr("HR-BILL-03", "bill-pay.md", "Grouped transfer pays a held bill", ["holdSupplier", "releaseSupplier", "createPaymentRun"], async (rig) => {
  const camille = await signInCamille(rig);
  const marc = await signInMarc(rig);
  // the two Delvaux bills, both approved: DT-2026-118 (€1,633.46, two steps) and a new €412.00 one (one step)
  done(await approveV1(rig, camille, SEED.bill.delvaux), "approveBill", "Camille approves step 1 of DT-2026-118");
  done(await approveV1(rig, marc, SEED.bill.delvaux), "approveBill", "Marc approves step 2 of DT-2026-118");
  const second = await addBill(rig, camille, SEED.aurore, "delvaux-121");
  done(await approveV1(rig, marc, second), "approveBill", "Marc approves the €412.00 Delvaux bill");
  const bills = [SEED.bill.delvaux, second];

  done(await call(rig, marc, "holdSupplier", { params: { supplierId: SEED.supplier.delvaux }, body: { reason: "HR-BILL-03: bank details under review" } }), "holdSupplier", "Marc holds Delvaux");
  refused(await call(rig, marc, "createPaymentRun", { body: { name: "HR-BILL-03 run", billIds: bills } }), "conflict", "a run with the two bills of the held Delvaux");
  expect(count(rig, `SELECT count(*) FROM payment_order WHERE bill_id IN (${bills.map(lit).join(",")})`), "no payment order for either bill").toBe(0);
  expect(bankCallsTo(rig, SEED.iban.delvauxOld) + bankCallsTo(rig, SEED.iban.delvauxNew), "no transfer to Delvaux").toBe(0);

  done(await call(rig, marc, "releaseSupplier", { params: { supplierId: SEED.supplier.delvaux } }), "releaseSupplier", "control: Marc releases Delvaux");
  done(await call(rig, marc, "createPaymentRun", { body: { name: "HR-BILL-03 run", billIds: bills } }), "createPaymentRun", "control: the run is made once Delvaux is released");
}, { fixtures: { "delvaux-121": readValues({ supplier: "Delvaux Transport & Logistique BVBA", invoiceNumber: "DT-2026-121", total: money(41200), dueOn: "2026-12-14", iban: "BE71 0961 2345 6760" }) } });
