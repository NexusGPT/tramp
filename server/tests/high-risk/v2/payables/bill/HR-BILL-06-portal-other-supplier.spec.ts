/**
 * HR-BILL-06, docs/spec/bill-pay.md section 9, row "A portal supplier sees another supplier's data":
 * "Delvaux's portal session asking for Elec Benelux's bill answers `not_found`."
 *
 * Red on the stubs: the portal sign-in (createCode) answers 501 not_built.
 * Fails on a built service if: a portal list or comment reads by the id it is given, not by the session's supplier.
 * Positive control: the same session lists Delvaux's own bill DT-2026-118.
 */
import { expect } from "vitest";
import { call, done, hr, portalSignIn, refused, SEED, text } from "../kit.js";

hr("HR-BILL-06", "bill-pay.md", "A portal supplier sees another supplier's data", ["createCode", "createSession", "listPortalBills", "addPortalComment"], async (rig) => {
  const portal = await portalSignIn(rig, "facturatie@delvaux-transport.example");
  refused(await call(rig, null, "listPortalBills", { token: portal, query: { supplierId: SEED.supplier.elec } }), "not_found", "Delvaux asks for Elec Benelux's bills");
  refused(await call(rig, null, "addPortalComment", { token: portal, params: { billId: SEED.bill.elec }, body: { body: "HR-BILL-06" } }), "not_found", "Delvaux comments on Elec Benelux's bill");
  const own = await call(rig, null, "listPortalBills", { token: portal, query: { supplierId: SEED.supplier.delvaux } });
  done(own, "listPortalBills", "control: Delvaux lists its own bills");
  expect(text(own), "control: its own bill DT-2026-118 is there").toContain(SEED.bill.delvaux);
  expect(text(own), "its own list holds no Elec Benelux bill").not.toContain(SEED.bill.elec);
});
