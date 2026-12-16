/**
 * HR-SUP-08, docs/spec/vendors.md section 9, row "A person's national number is shown to a member":
 * "A member's `getSupplier` on a person beneficiary returns no `nationalNumber` field." Lists carry the same rule.
 *
 * Red on the stubs: createSupplier answers 501 not_built.
 * Fails on a built service if: a member's supplier read or list carries the national number.
 * Positive control: Marc (finance lead) reads the number.
 */
import { expect } from "vitest";
import { call, done, hr, idOf, objects, SEED, signInCamille, signInMarc } from "../kit.js";

const NN = "90.02.14-123.63"; // invented

hr("HR-SUP-08", "vendors.md", "A person's national number is shown to a member", ["createSupplier", "getSupplier", "listSuppliers"], async (rig) => {
  const marc = await signInMarc(rig);
  const camille = await signInCamille(rig);
  const created = await call(rig, marc, "createSupplier", { body: { name: "Sarah Dubois", kind: "person", nationalNumber: NN, email: "sarah.dubois@freelance-example.test", entityIds: [SEED.aurore] } });
  done(created, "createSupplier", "Marc adds a person beneficiary");
  const supplierId = idOf(created.body, "prefix:sup", "createSupplier");
  for (const [op, input] of [["getSupplier", { params: { supplierId } }], ["listSuppliers", { query: { search: "Sarah Dubois" } }]] as const) {
    const a = await call(rig, camille, op, input);
    done(a, op, `Camille (member) ${op}`);
    expect(objects(a.body, (o) => "nationalNumber" in o).length, `${op}: no nationalNumber field`).toBe(0);
    expect(a.text, `${op}: the number appears nowhere`).not.toContain(NN);
  }
  expect((await call(rig, marc, "getSupplier", { params: { supplierId } })).text, "control: Marc reads the number").toContain(NN);
});
