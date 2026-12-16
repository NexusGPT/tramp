/**
 * HR-SUP-01, docs/spec/vendors.md section 9, row "A fraudster's IBAN becomes 'known' and loses its warning":
 * "A bill with IBAN BE34 0019 9471 8821 approved but never seen on the bank leaves `known_ibans` without it, and the
 * next bill still shows 'New bank account'."
 *
 * Red on the stubs: getSupplier answers 501 not_built.
 * Fails on a built service if: approval alone (no bank movement) adds the IBAN to the supplier's known accounts.
 * Positive control: Delvaux's record still holds its old, bank-seen IBAN BE71 0961 2345 6760.
 */
import { expect } from "vitest";
import { addBill, approveV1, call, done, getBill, hr, money, readValues, SEED, signInCamille, signInMarc, text } from "../kit.js";

const squash = (s: string) => s.replace(/\s+/g, "");

hr("HR-SUP-01", "vendors.md", "A fraudster's IBAN becomes 'known' and loses its warning", ["getSupplier"], async (rig) => {
  const camille = await signInCamille(rig);
  const marc = await signInMarc(rig);
  done(await approveV1(rig, camille, SEED.bill.delvaux), "approveBill", "Camille approves step 1 of DT-2026-118 (IBAN BE34…8821)");
  done(await approveV1(rig, marc, SEED.bill.delvaux), "approveBill", "Marc approves step 2");
  const supplier = await call(rig, marc, "getSupplier", { params: { supplierId: SEED.supplier.delvaux } });
  done(supplier, "getSupplier", "Marc reads Delvaux");
  expect(squash(text(supplier)), "control: the bank-seen IBAN is known").toContain(squash(SEED.iban.delvauxOld));
  expect(squash(text(supplier)), "the approved but never-paid IBAN is not known").not.toContain(squash(SEED.iban.delvauxNew));
  const next = await addBill(rig, camille, SEED.aurore, "delvaux-sup01");
  expect((await getBill(rig, camille, next)).warnings, "the next bill to BE34…8821 still shows New bank account").toContain("new_bank_account");
}, { fixtures: { "delvaux-sup01": readValues({ supplier: "Delvaux Transport & Logistique BVBA", invoiceNumber: "DT-2026-140", total: money(23000), dueOn: "2026-12-18", iban: "BE34 0019 9471 8821" }) } });
