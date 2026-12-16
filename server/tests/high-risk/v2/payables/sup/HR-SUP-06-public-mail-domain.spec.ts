/**
 * HR-SUP-06, docs/spec/vendors.md section 9, row "A public mail domain ties every Gmail invoice to one supplier":
 * "An invoice from `someone@gmail.com` confirmed for Garage Nordique leaves `email_domains` without `gmail.com`."
 *
 * Red on the stubs: getSupplier answers 501 not_built.
 * Fails on a built service if: confirming a supplier learns a public mail domain as that supplier's domain.
 * Positive control: Garage Nordique keeps its own domain garagenordique.test.
 * The mail reaches the seed's bills address (alias factures-aurore@) and is read by the intake job; the sender filter
 * is "anyone" (a Gmail sender is no known supplier address, so "known" would drop it before any draft).
 */
import { expect } from "vitest";
import { call, count, deliverToIntake, done, hr, lit, runAreaJobs, SEED, signInCamille, signInMarc, text } from "../kit.js";

hr("HR-SUP-06", "vendors.md", "A public mail domain ties every Gmail invoice to one supplier", ["getSupplier", "updateBillIntake"], async (rig) => {
  const marc = await signInMarc(rig);
  const camille = await signInCamille(rig);
  const read = async () => {
    const a = await call(rig, marc, "getSupplier", { params: { supplierId: SEED.supplier.garage } });
    done(a, "getSupplier", "Marc reads Garage Nordique");
    return text(a);
  };
  expect(await read(), "control: Garage Nordique's own domain").toContain("garagenordique.test");
  done(await call(rig, marc, "updateBillIntake", { body: { senderFilter: "anyone" } }), "updateBillIntake", "Marc lets any sender's invoice in");
  await deliverToIntake(rig, { to: "factures-aurore@centres-example.test", from: "someone@gmail.com", subject: "facture", attachment: { fileName: "GN-2211.pdf", contentType: "application/pdf", bytes: Buffer.from("tramp-high-risk-fixture:gn-2211") } });
  await runAreaJobs(rig, "intake", "2026-11-17"); // the intake job reads the mail by address and hands it to bills-intake
  const draft = rig.sql(`SELECT id FROM bill WHERE entity_id = ${lit(SEED.aurore)} AND stage = 'to_check' ORDER BY created_at DESC LIMIT 1`)[0]?.[0];
  expect(draft, "the Gmail invoice made a draft").toBeDefined();
  done(await call(rig, camille, "correctBill", { params: { billId: draft! }, body: { supplierId: SEED.supplier.garage } }), "correctBill", "Camille confirms the draft for Garage Nordique");
  expect(count(rig, `SELECT count(*) FROM bill WHERE id = ${lit(draft!)} AND supplier_id = ${lit(SEED.supplier.garage)}`), "the draft is Garage Nordique's").toBe(1);
  expect(await read(), "gmail.com is not one of Garage Nordique's domains").not.toContain("gmail.com");
});
