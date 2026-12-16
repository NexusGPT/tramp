/**
 * HR-SUP-02, docs/spec/vendors.md section 9, row "A supplier's form answer pays to a new account at once":
 * "After the Delvaux form sends a new IBAN, Pay on bill DT-2026-118 still shows the old target until Marc approves
 * the change."
 *
 * Red on the stubs: draftSupplierRequest answers 501 not_built.
 * Fails on a built service if: a form answer writes the IBAN to the live supplier or to a bill's payment target.
 * Positive control: Marc approves the change; Delvaux's record then holds the form's IBAN.
 */
import { expect } from "vitest";
import { call, changeIdsNaming, done, getBill, hr, SEED, sendSupplierForm, signInMarc, supplierFormCode, text } from "../kit.js";

const FORM_IBAN = "BE68 5390 0754 7034"; // published example IBAN (checksum-valid, documented as an example, never a real person's account)
const squash = (s: string) => s.replace(/\s+/g, "");

hr("HR-SUP-02", "vendors.md", "A supplier's form answer pays to a new account at once", ["draftSupplierRequest", "sendSupplierRequest", "answerSupplierForm", "listSupplierChanges", "decideSupplierChange", "getSupplier", "supplierFormCode"], async (rig) => {
  const marc = await signInMarc(rig);
  const before = squash(text(await call(rig, marc, "getBill", { params: { billId: SEED.bill.delvaux } })));
  const { formToken } = await sendSupplierForm(rig, marc, SEED.supplier.delvaux, SEED.aurore, ["bank_account"]);
  const code = await supplierFormCode(rig, formToken); // the form opens and answers only with its code (SUP-25)
  const answered = await call(rig, null, "answerSupplierForm", { params: { token: formToken }, body: { code, bankAccount: { iban: FORM_IBAN, holderName: "Delvaux Transport & Logistique BVBA" } } });
  done(answered, "answerSupplierForm", "Delvaux answers the form with a new IBAN");
  const after = squash(text(await call(rig, marc, "getBill", { params: { billId: SEED.bill.delvaux } })));
  expect(after, "Pay on DT-2026-118 does not target the form's IBAN").not.toContain(squash(FORM_IBAN));
  expect(after.includes(squash(SEED.iban.delvauxNew)), "Pay keeps the bill's own target").toBe(before.includes(squash(SEED.iban.delvauxNew)));
  expect((await getBill(rig, marc, SEED.bill.delvaux)).stage, "the bill is unchanged").toBe("to_approve");

  const changes = await call(rig, marc, "listSupplierChanges", { query: { state: "pending", supplierId: SEED.supplier.delvaux } });
  const [changeId] = changeIdsNaming(changes.body, FORM_IBAN); // the seed's own pending change names another IBAN
  expect(changeId, "a pending change names the form's IBAN").toBeTruthy();
  done(await call(rig, marc, "decideSupplierChange", { params: { changeId: changeId! }, body: { decision: "approve" } }), "decideSupplierChange", "control: Marc approves the change");
  expect(squash(text(await call(rig, marc, "getSupplier", { params: { supplierId: SEED.supplier.delvaux } }))), "control: Delvaux now holds the form's IBAN").toContain(squash(FORM_IBAN));
});
