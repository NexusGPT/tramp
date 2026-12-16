/**
 * HR-PUR-13, docs/spec/procurement.md section 9, row "A supplier's IBAN changes through onboarding":
 * "A supplier-details answer with a new IBAN raises version 1's changed-account warning on the next bill."
 *
 * Red on the stubs: draftSupplierRequest answers 501 not_built.
 * Fails on a built service if: an IBAN from a supplier's own answer is treated as known (bank-seen).
 * Positive control: the bill before the answer, to the old IBAN, carries no such warning.
 */
import { expect } from "vitest";
import { addBill, call, done, getBill, hr, money, readValues, SEED, sendSupplierForm, signInCamille, signInMarc } from "../kit.js";

const NEW_IBAN = "BE88 0000 0000 3021"; // invented

hr("HR-PUR-13", "procurement.md", "A supplier's IBAN changes through onboarding", ["draftSupplierRequest", "sendSupplierRequest", "answerSupplierForm"], async (rig) => {
  const marc = await signInMarc(rig);
  const camille = await signInCamille(rig);
  const { formToken } = await sendSupplierForm(rig, marc, "sup_hendrick1", SEED.aurore, ["bank_account"]);
  const old = await addBill(rig, camille, SEED.aurore, "hendrickx-old");
  expect((await getBill(rig, camille, old)).warnings, "control: a bill to the known IBAN has no new-account warning").not.toContain("new_bank_account");
  done(await call(rig, null, "answerSupplierForm", { params: { token: formToken }, body: { bankAccount: { iban: NEW_IBAN, holderName: "Hendrickx Print" } } }), "answerSupplierForm", "Hendrickx answers its details with a new IBAN");
  const next = await addBill(rig, camille, SEED.aurore, "hendrickx-new");
  expect((await getBill(rig, camille, next)).warnings, "the next bill to the new IBAN shows the changed-account warning").toContain("new_bank_account");
}, {
  fixtures: {
    "hendrickx-old": readValues({ supplier: "Hendrickx Print", invoiceNumber: "HP-9902", total: money(18000), dueOn: "2026-12-11", iban: "BE83 0000 0000 9753" }),
    "hendrickx-new": readValues({ supplier: "Hendrickx Print", invoiceNumber: "HP-9903", total: money(18000), dueOn: "2026-12-18", iban: NEW_IBAN }),
  },
});
