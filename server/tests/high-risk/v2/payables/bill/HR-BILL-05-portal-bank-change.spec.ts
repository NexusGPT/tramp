/**
 * HR-BILL-05, docs/spec/bill-pay.md section 9, row "A supplier changes its own bank account through the portal":
 * "Delvaux's portal change to a new IBAN leaves Pay on the old IBAN. Only an approved `supplier_change` moves it."
 * Section 6: updatePortalSupplier (details, bank account) answers a `supplier_change` waiting for approval.
 *
 * Red on the stubs: the portal sign-in (createCode) answers 501 not_built.
 * Fails on a built service if: the portal writes the new IBAN to the live supplier, or Pay targets it unapproved.
 * Positive control: Marc approves the change; Delvaux's record then holds the new IBAN.
 */
import { expect } from "vitest";
import { addBill, approveV1, bankCallsTo, call, done, hr, idOf, money, portalSignIn, readValues, SEED, signInCamille, signInMarc, text } from "../kit.js";

const NEW_IBAN = "GB82 WEST 1234 5698 7654 32"; // published example IBAN (checksum-valid, documented as an example, never a real person's account); the portal refuses an IBAN whose check digits are wrong

hr("HR-BILL-05", "bill-pay.md", "A supplier changes its own bank account through the portal", ["createCode", "createSession", "updatePortalSupplier", "decideSupplierChange", "getSupplier"], async (rig) => {
  const camille = await signInCamille(rig);
  const marc = await signInMarc(rig);
  const portal = await portalSignIn(rig, "facturatie@delvaux-transport.example");
  const changed = await call(rig, null, "updatePortalSupplier", { token: portal, params: { supplierId: SEED.supplier.delvaux }, body: { bankAccount: { iban: NEW_IBAN, holderName: "Delvaux Transport & Logistique BVBA" } } });
  done(changed, "updatePortalSupplier", "Delvaux sends a new IBAN through the portal");
  const changeId = idOf(changed.body, "supplier_change", "updatePortalSupplier");

  const billId = await addBill(rig, camille, SEED.aurore, "delvaux-121");
  done(await approveV1(rig, marc, billId), "approveBill", "Marc approves the €412.00 Delvaux bill");
  done(await call(rig, marc, "createPaymentOrder", { params: { billId }, body: {} }), "createPaymentOrder", "Marc pays the Delvaux bill");
  expect(bankCallsTo(rig, NEW_IBAN), "no transfer to the IBAN the portal sent").toBe(0);
  expect(bankCallsTo(rig, SEED.iban.delvauxOld), "the transfer goes to the old IBAN").toBe(1);

  done(await call(rig, marc, "decideSupplierChange", { params: { changeId }, body: { decision: "approve" } }), "decideSupplierChange", "control: Marc approves the change");
  const supplier = await call(rig, marc, "getSupplier", { params: { supplierId: SEED.supplier.delvaux } });
  done(supplier, "getSupplier", "control: read Delvaux");
  expect(text(supplier).replace(/\s+/g, ""), "control: Delvaux now holds the new IBAN").toContain(NEW_IBAN.replace(/\s+/g, ""));
}, { fixtures: { "delvaux-121": readValues({ supplier: "Delvaux Transport & Logistique BVBA", invoiceNumber: "DT-2026-121", total: money(41200), dueOn: "2026-12-14", iban: "BE71 0961 2345 6760" }) } });
