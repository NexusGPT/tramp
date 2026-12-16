/**
 * HR-BILL-10, docs/spec/bill-pay.md section 9, row "A national number of a person beneficiary is shown to a member":
 * "Camille (member) reading the fee form gets `not_allowed`; the supplier record shown to her has no national
 * number field."
 *
 * Red on the stubs: createSupplier answers 501 not_built.
 * Fails on a built service if: a member reads the fee form, or a member's supplier answer carries the number.
 * Positive control: Marc (finance lead) reads the same supplier with its national number, and the fee form.
 */
import { expect } from "vitest";
import { call, done, hr, idOf, objects, refused, SEED, signInCamille, signInMarc } from "../kit.js";

const NATIONAL_NUMBER = "85.07.30-033.28"; // invented

hr("HR-BILL-10", "bill-pay.md", "A national number of a person beneficiary is shown to a member", ["createSupplier", "getSupplier", "getFeeForm"], async (rig) => {
  const marc = await signInMarc(rig);
  const camille = await signInCamille(rig);
  const created = await call(rig, marc, "createSupplier", { body: { name: "Julien Masson", kind: "person", nationalNumber: NATIONAL_NUMBER, email: "julien.masson@fee-example.test", entityIds: [SEED.aurore] } });
  done(created, "createSupplier", "Marc adds a person beneficiary with a national number");
  const supplierId = idOf(created.body, "prefix:sup", "createSupplier");

  refused(await call(rig, camille, "getFeeForm", { params: { entityId: SEED.aurore, year: "2026" } }), "not_allowed", "Camille (member) opens Aurore's 2026 fee form");
  const seen = await call(rig, camille, "getSupplier", { params: { supplierId } });
  done(seen, "getSupplier", "Camille reads the beneficiary");
  expect(objects(seen.body, (o) => "nationalNumber" in o).length, "no nationalNumber field in her answer").toBe(0);
  expect(seen.text, "the number appears nowhere in her answer").not.toContain(NATIONAL_NUMBER);

  const lead = await call(rig, marc, "getSupplier", { params: { supplierId } });
  done(lead, "getSupplier", "control: Marc reads the beneficiary");
  expect(lead.text, "control: Marc sees the national number").toContain(NATIONAL_NUMBER);
  done(await call(rig, marc, "getFeeForm", { params: { entityId: SEED.aurore, year: "2026" } }), "getFeeForm", "control: Marc opens the fee form");
});
