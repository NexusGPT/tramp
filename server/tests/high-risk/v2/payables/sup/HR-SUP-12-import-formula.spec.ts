/**
 * HR-SUP-12, docs/spec/vendors.md section 9, row "A file import runs a formula in a spreadsheet":
 * "The template download of a supplier named `=HYPERLINK("x")` holds `'=HYPERLINK("x")`."
 *
 * Red on the stubs: createSupplier answers 501 not_built.
 * Fails on a built service if: a cell starting with = + - @ leaves without its leading quote (DIGEST-V2 escaping rule).
 * Positive control: the template holds the supplier's row.
 */
import { expect } from "vitest";
import { call, done, fileText, hr, signInMarc } from "../kit.js";

const NAME = '=HYPERLINK("x")';

hr("HR-SUP-12", "vendors.md", "A file import runs a formula in a spreadsheet", ["createSupplier", "supplierTemplate"], async (rig) => {
  const marc = await signInMarc(rig);
  done(await call(rig, marc, "createSupplier", { body: { name: NAME, email: "formula@supplier-example.test" } }), "createSupplier", "Marc adds a supplier named =HYPERLINK(\"x\")");
  const template = await call(rig, marc, "supplierTemplate", { query: { mode: "update" } });
  done(template, "supplierTemplate", "Marc downloads the update template");
  const csv = await fileText(rig, template, "the template file");
  expect(csv, "control: the template holds the supplier").toContain("HYPERLINK");
  expect(csv, "the name leaves with its leading quote").toContain("'=HYPERLINK(");
  const cells = csv.split(/[\n,;\t]/).map((c) => c.trim().replace(/^"/, ""));
  expect(cells.filter((c) => c.startsWith("=")), "no cell starts with =").toEqual([]);
});
