/**
 * HR-PUR-05, docs/spec/procurement.md section 9, row "A PO of another entity is shown":
 * "Julie (Lumen only) reads AUR-PO-0001: `not_found`, same body as a missing id."
 *
 * Red on the stubs: issuePurchaseOrder answers 501 not_built.
 * Fails on a built service if: a PO is read without the reader's entities, or answers 403.
 * Positive control: Marc reads the PO.
 */
import { expect } from "vitest";
import { call, done, hr, person, refused, SEED, signInMarc } from "../kit.js";
import { issuePo } from "./po.js";

hr("HR-PUR-05", "procurement.md", "A PO of another entity is shown", ["issuePurchaseOrder", "getPurchaseOrder"], async (rig) => {
  const marc = await signInMarc(rig);
  const julie = await person(rig, marc, "Julie Martens", "member", [SEED.lumen]);
  const poId = await issuePo(rig, marc, { entityId: SEED.aurore, supplierId: SEED.supplier.garage, cents: 64000, memo: "Van service" });
  const real = await call(rig, julie, "getPurchaseOrder", { params: { poId } });
  const missing = await call(rig, julie, "getPurchaseOrder", { params: { poId: "pur_zz0000hr05" } });
  refused(real, "not_found", "Julie (Lumen) reads Aurore's PO");
  expect(real.text.split(poId).join("<id>"), "the same body as a missing PO").toBe(missing.text.split("pur_zz0000hr05").join("<id>"));
  done(await call(rig, marc, "getPurchaseOrder", { params: { poId } }), "getPurchaseOrder", "control: Marc reads the PO");
});
