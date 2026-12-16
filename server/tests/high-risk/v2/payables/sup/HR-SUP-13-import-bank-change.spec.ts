/**
 * HR-SUP-13, docs/spec/vendors.md section 9, row "An import changes a bank account without approval":
 * "A bulk update row with a new IBAN for Delvaux leaves the live account unchanged and makes one pending change."
 *
 * Red on the stubs: importSuppliers answers 501 not_built.
 * Fails on a built service if: the import writes the IBAN to the live supplier, or makes no change to approve.
 * Positive control: Delvaux still holds its old IBAN, and exactly one pending change names the new one.
 */
import { expect } from "vitest";
import { call, changeIdsNaming, done, hr, SEED, signInMarc, text } from "../kit.js";

const NEW_IBAN = "DE89 3704 0044 0532 0130 00"; // published example IBAN (checksum-valid, documented as an example, never a real person's account)
const squash = (s: string) => s.replace(/\s+/g, "");

hr("HR-SUP-13", "vendors.md", "An import changes a bank account without approval", ["importSuppliers", "getSupplier", "listSupplierChanges"], async (rig) => {
  const marc = await signInMarc(rig);
  const csv = `id,name,iban\n${SEED.supplier.delvaux},Delvaux Transport & Logistique BVBA,${NEW_IBAN}\n`;
  const imported = await call(rig, marc, "importSuppliers", { body: { file: { fileName: "suppliers-update.csv", contentType: "text/csv", contentBase64: Buffer.from(csv).toString("base64") }, mode: "update", dryRun: false } });
  done(imported, "importSuppliers", "Marc imports a bulk update with a new IBAN for Delvaux");
  const live = squash(text(await call(rig, marc, "getSupplier", { params: { supplierId: SEED.supplier.delvaux } })));
  expect(live, "control: the old IBAN is still live").toContain(squash(SEED.iban.delvauxOld));
  expect(live, "the new IBAN is not live").not.toContain(squash(NEW_IBAN));
  const pending = await call(rig, marc, "listSupplierChanges", { query: { state: "pending", supplierId: SEED.supplier.delvaux } });
  done(pending, "listSupplierChanges", "Marc lists the pending changes of Delvaux");
  expect(changeIdsNaming(pending.body, NEW_IBAN).length, "one pending change names the new IBAN (the seed holds one of its own)").toBe(1);
  expect(squash(pending.text), "the pending change names the new IBAN").toContain(squash(NEW_IBAN));
});
