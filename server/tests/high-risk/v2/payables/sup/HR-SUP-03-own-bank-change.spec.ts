/**
 * HR-SUP-03, docs/spec/vendors.md section 9, row "A requester approves their own bank change":
 * "Camille adds an IBAN to Delvaux and calls `decideSupplierChange` approve: `not_allowed`."
 *
 * Red on the stubs: bankAccountsSupplier answers 501 not_built.
 * Fails on a built service if: the person who asked a bank change can approve it.
 * Positive control: Marc approves the same change.
 */
import { call, done, hr, idOf, refused, SEED, signInCamille, signInMarc } from "../kit.js";

hr("HR-SUP-03", "vendors.md", "A requester approves their own bank change", ["bankAccountsSupplier", "decideSupplierChange"], async (rig) => {
  const camille = await signInCamille(rig);
  const marc = await signInMarc(rig);
  const added = await call(rig, camille, "bankAccountsSupplier", { params: { supplierId: SEED.supplier.delvaux }, body: { iban: "NL91 ABNA 0417 1643 00", holderName: "Delvaux Transport & Logistique BVBA" } });
  done(added, "bankAccountsSupplier", "Camille adds an IBAN to Delvaux");
  const changeId = idOf(added.body, "supplier_change", "bankAccountsSupplier");
  refused(await call(rig, camille, "decideSupplierChange", { params: { changeId }, body: { decision: "approve" } }), "not_allowed", "Camille approves her own bank change");
  done(await call(rig, marc, "decideSupplierChange", { params: { changeId }, body: { decision: "approve" } }), "decideSupplierChange", "control: Marc approves it");
});
