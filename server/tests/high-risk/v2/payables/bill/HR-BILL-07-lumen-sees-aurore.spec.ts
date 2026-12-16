/**
 * HR-BILL-07, docs/spec/bill-pay.md section 9, row "A person of Lumen sees Aurore's bills":
 * "A member scoped to Lumen asking `GET /v1/bills/bill_dt2026118` answers `not_found`." The version 2 views of a
 * bill (activity, comments) hold the same scope: each answers like a bill that does not exist.
 *
 * Red on the stubs: getBillActivity answers 501 not_built.
 * Fails on a built service if: a version 2 bill view reads the bill without the session's entities, or answers 403.
 * Positive control: Marc (finance lead) reads the same activity; a missing bill answers the same body.
 */
import { expect } from "vitest";
import { call, done, hr, refused, SEED, SOFIA, signInMarc } from "../kit.js";

hr("HR-BILL-07", "bill-pay.md", "A person of Lumen sees Aurore's bills", ["getBillActivity", "listBillComments"], async (rig) => {
  const sofia = await rig.signIn(SOFIA);
  const marc = await signInMarc(rig);
  expect(sofia.me.entitiesInScope.map((e) => e.id), "Sofia's scope is Centre Lumen only").toEqual([SEED.lumen]);
  const missing = "bill_zz0000hr07";
  for (const op of ["getBill", "getBillActivity", "listBillComments"]) {
    const real = await call(rig, sofia, op, { params: { billId: SEED.bill.delvaux } });
    const none = await call(rig, sofia, op, { params: { billId: missing } });
    refused(real, "not_found", `Sofia (Lumen) ${op} on Aurore's DT-2026-118`);
    expect(real.text.split(SEED.bill.delvaux).join("<id>"), `${op}: the same body as a bill that does not exist`).toBe(none.text.split(missing).join("<id>"));
  }
  done(await call(rig, marc, "getBillActivity", { params: { billId: SEED.bill.delvaux } }), "getBillActivity", "control: Marc reads the activity of DT-2026-118");
});
