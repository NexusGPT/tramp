/**
 * HR-SUP-15, docs/spec/vendors.md section 9, row "A contract of another entity shows its price":
 * "A Lumen member `getContract` on an Aurore contract answers `not_found`."
 *
 * Red on the stubs: createContract answers 501 not_built.
 * Fails on a built service if: a contract is read without the reader's entities, or answers 403.
 * Positive control: Marc reads the contract; a missing contract answers the same body as Sofia's read.
 */
import { expect } from "vitest";
import { call, done, hr, idOf, money, refused, SEED, SOFIA, signInMarc } from "../kit.js";

hr("HR-SUP-15", "vendors.md", "A contract of another entity shows its price", ["createContract", "getContract"], async (rig) => {
  const marc = await signInMarc(rig);
  const sofia = await rig.signIn(SOFIA);
  const created = await call(rig, marc, "createContract", { body: { entityId: SEED.aurore, supplierId: SEED.supplier.elec, name: "Electricity 2026-2028", amount: money(1310616), startsOn: "2026-01-01", endsOn: "2028-12-31" } });
  done(created, "createContract", "Marc adds Aurore's Elec Benelux contract");
  const contractId = idOf(created.body, "prefix:ctr", "createContract");
  const real = await call(rig, sofia, "getContract", { params: { contractId } });
  const missing = await call(rig, sofia, "getContract", { params: { contractId: "ctr_zz0000hr15" } });
  refused(real, "not_found", "Sofia (Lumen) reads Aurore's contract");
  expect(real.text.split(contractId).join("<id>"), "the same body as a missing contract").toBe(missing.text.split("ctr_zz0000hr15").join("<id>"));
  expect(real.text, "no price leaks").not.toContain("1310616");
  done(await call(rig, marc, "getContract", { params: { contractId } }), "getContract", "control: Marc reads the contract");
});
