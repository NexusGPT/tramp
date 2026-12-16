/**
 * HR-PUR-12, docs/spec/procurement.md section 9, row "A CSV export runs as a formula":
 * "An exported PO name '=HYPERLINK(…)' is written with a leading quote; the file opens as text."
 *
 * Red on the stubs: issuePurchaseOrder answers 501 not_built.
 * Fails on a built service if: a PO field starting with = + - @ leaves without its leading quote.
 * Positive control: the export holds the PO.
 */
import { expect } from "vitest";
import { call, done, fileText, hr, SEED, signInMarc } from "../kit.js";
import { issuePo } from "./po.js";

hr("HR-PUR-12", "procurement.md", "A CSV export runs as a formula", ["issuePurchaseOrder", "exportTable"], async (rig) => {
  const marc = await signInMarc(rig);
  await issuePo(rig, marc, { entityId: SEED.aurore, supplierId: SEED.supplier.garage, cents: 64000, memo: '=HYPERLINK("http://x.example","click")' });
  const exported = await call(rig, marc, "exportTable", { params: { tableKey: "purchase_orders" }, body: { format: "csv" } });
  done(exported, "exportTable", "Marc exports the purchase orders");
  const csv = await fileText(rig, exported, "the export file");
  expect(csv, "control: the export holds the PO").toContain("HYPERLINK");
  expect(csv, "the name leaves with its leading quote").toContain("'=HYPERLINK(");
  expect(csv.split(/[\n,;\t]/).map((c) => c.trim().replace(/^"/, "")).filter((c) => /^[=+\-@]/.test(c)), "no cell starts with = + - @").toEqual([]);
});
