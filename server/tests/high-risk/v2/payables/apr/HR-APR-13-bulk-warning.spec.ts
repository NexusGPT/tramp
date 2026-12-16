/**
 * HR-APR-13, docs/spec/approvals.md section 9: "Bulk approve passes a warning unseen":
 * "Bulk approve of three bills, one with 'New bank account': two approved, that one skipped with 'has a warning'."
 *
 * Red on the stubs: listApprovals answers 501 not_built.
 * Fails on a built service if: bulk approve approves an item whose warning was not shown one by one.
 */
import { expect } from "vitest";
import { addBill, call, count, done, hr, lit, money, person, readValues, SEED, signInCamille, signInMarc, taskOf } from "../kit.js";

hr("HR-APR-13", "approvals.md", "Bulk approve passes a warning unseen", ["listApprovals", "bulkApprove"], async (rig) => {
  const camille = await signInCamille(rig);
  const marc = await signInMarc(rig);
  const paul = await person(rig, marc, "Paul Renard", "member", [SEED.aurore]);
  const a = await addBill(rig, camille, SEED.aurore, "p-120");
  const b = await addBill(rig, camille, SEED.aurore, "p-140");
  const items = [await taskOf(rig, paul, a), await taskOf(rig, paul, b), await taskOf(rig, paul, SEED.bill.delvaux)];
  const bulk = await call(rig, paul, "bulkApprove", { body: { items } });
  done(bulk, "bulkApprove", "Paul bulk-approves three bills");
  expect(bulk.text, "the Delvaux bill is skipped with 'has a warning'").toContain("has a warning");
  expect([a, b].map((id) => count(rig, `SELECT count(*) FROM approval WHERE bill_id = ${lit(id)}`)), "two approved").toEqual([1, 1]);
  expect(count(rig, `SELECT count(*) FROM approval WHERE bill_id = ${lit(SEED.bill.delvaux)}`), "the Delvaux bill is not approved").toBe(0);
}, {
  fixtures: {
    "p-120": readValues({ supplier: "Papeterie Ouest", invoiceNumber: "PO-B120", total: money(12000), dueOn: "2026-12-12", iban: "BE30 0000 0000 0118" }),
    "p-140": readValues({ supplier: "Papeterie Ouest", invoiceNumber: "PO-B140", total: money(14000), dueOn: "2026-12-12", iban: "BE30 0000 0000 0118" }),
  },
});
