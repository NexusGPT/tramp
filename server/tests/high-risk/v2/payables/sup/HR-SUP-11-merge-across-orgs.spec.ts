/**
 * HR-SUP-11, docs/spec/vendors.md section 9, row "A merge moves records across organisations":
 * "`mergeSuppliers` with a supplier id of another organisation answers `not_found` and moves nothing."
 *
 * Red on the stubs: createSupplier answers 501 not_built.
 * Fails on a built service if: a merge reads the primary id without the organisation, or moves any bill.
 * Positive control: a dry run with Delvaux as primary answers 200.
 */
import { expect } from "vitest";
import { call, count, done, hr, lit, objects, refused, SEED, signInMarc } from "../kit.js";

const OTHER = "sup_teamcarr1"; // a supplier of another organisation of the seed (server/seed/data/others.ts)

hr("HR-SUP-11", "vendors.md", "A merge moves records across organisations", ["createSupplier", "listSupplierDuplicates", "mergeSuppliers"], async (rig) => {
  const marc = await signInMarc(rig);
  expect(count(rig, `SELECT count(*) FROM supplier WHERE id = ${lit(OTHER)} AND organisation_id <> ${lit(SEED.org)}`), "control: the seed holds a supplier of another organisation").toBe(1);
  done(await call(rig, marc, "createSupplier", { body: { name: "Delvaux Transport & Logistique", email: "facturatie@delvaux-transport.example" } }), "createSupplier", "Marc adds a near-duplicate of Delvaux");
  const dups = await call(rig, marc, "listSupplierDuplicates", { query: { state: "open" } });
  done(dups, "listSupplierDuplicates", "Marc lists the duplicates");
  const duplicateId = objects(dups.body, (o) => typeof o.id === "string" && JSON.stringify(o).includes(SEED.supplier.delvaux))[0]?.id as string | undefined;
  expect(duplicateId, "the near-duplicate is listed against Delvaux").toBeDefined();
  const billsOf = (id: string) => count(rig, `SELECT count(*) FROM bill WHERE supplier_id = ${lit(id)}`);
  const before = { delvaux: billsOf(SEED.supplier.delvaux), other: billsOf(OTHER) };
  refused(await call(rig, marc, "mergeSuppliers", { params: { duplicateId: duplicateId! }, body: { primaryId: OTHER, dryRun: false } }), "not_found", "merge into another organisation's supplier");
  expect({ delvaux: billsOf(SEED.supplier.delvaux), other: billsOf(OTHER) }, "nothing moved").toEqual(before);
  done(await call(rig, marc, "mergeSuppliers", { params: { duplicateId: duplicateId! }, body: { primaryId: SEED.supplier.delvaux, dryRun: true } }), "mergeSuppliers", "control: a dry run into Delvaux");
});
