/**
 * HR-PUR-08, docs/spec/procurement.md section 9, row "A bill counted twice against a PO":
 * "A second €895.40 Hygiena bill on LUM-PO-0007 (fully billed) shows the paid-twice-on-PO warning and is not matched
 * without a person's confirm." PUR-52: the warning reads "PO already fully billed".
 *
 * Red on the stubs: createSupplier answers 501 not_built.
 * Fails on a built service if: a second bill is matched to a fully billed PO without a person's confirm.
 * Positive control: the first €895.40 bill matches.
 */
import { expect } from "vitest";
import { addBill, call, done, hr, idOf, money, readValues, SEED, SOFIA, signInMarc } from "../kit.js";
import { issuePo } from "./po.js";

hr("HR-PUR-08", "procurement.md", "A bill counted twice against a PO", ["createSupplier", "issuePurchaseOrder", "matchToPurchaseOrder", "getBillPurchaseOrder"], async (rig) => {
  const marc = await signInMarc(rig);
  const sofia = await rig.signIn(SOFIA);
  const created = await call(rig, marc, "createSupplier", { body: { name: "Hygiena Pro SRL", email: "factures@hygiena-example.test", ibans: ["BE19 0000 0000 8954"] } });
  done(created, "createSupplier", "Marc adds Hygiena Pro SRL");
  const hygiena = idOf(created.body, "prefix:sup", "createSupplier");
  const poId = await issuePo(rig, marc, { entityId: SEED.lumen, supplierId: hygiena, cents: 89540, memo: "Cleaning products" });
  const first = await addBill(rig, sofia, SEED.lumen, "hygiena-1");
  done(await call(rig, marc, "matchToPurchaseOrder", { body: { poId, subject: { type: "bill", id: first } } }), "matchToPurchaseOrder", "control: the first €895.40 bill matches");
  const second = await addBill(rig, sofia, SEED.lumen, "hygiena-2");
  const twice = await call(rig, marc, "matchToPurchaseOrder", { body: { poId, subject: { type: "bill", id: second } } });
  expect(twice.text, "the second match shows the paid-twice-on-PO warning").toContain("PO already fully billed");
  const view = await call(rig, sofia, "getBillPurchaseOrder", { params: { billId: second } });
  done(view, "getBillPurchaseOrder", "Sofia opens the PO block of the second bill");
  expect(view.text, "the second bill shows the warning").toContain("PO already fully billed");
  expect(view.text, "the second bill is not matched without a person's confirm").not.toMatch(/"(state|status)"\s*:\s*"(confirmed|matched)"/);
}, {
  fixtures: {
    "hygiena-1": readValues({ supplier: "Hygiena Pro SRL", invoiceNumber: "HY-0451", total: money(89540), dueOn: "2026-12-12", iban: "BE19 0000 0000 8954" }),
    "hygiena-2": readValues({ supplier: "Hygiena Pro SRL", invoiceNumber: "HY-0462", total: money(89540), dueOn: "2026-12-19", iban: "BE19 0000 0000 8954" }),
  },
});
