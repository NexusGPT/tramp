/**
 * HR-APR-02, docs/spec/approvals.md section 9: "A large bill passes with one approval":
 * "A €500.00 Aurore bill added by Camille and approved by Paul at step 1 stays `to_approve`; only Marc's approval
 * moves it to `to_pay`; a €499.99 bill moves after one."
 *
 * Red on the stubs: listApprovals answers 501 not_built.
 * Fails on a built service if: the €500 boundary is off by one cent, or one approval moves a €500.00 bill.
 */
import { expect } from "vitest";
import { addBill, approveItem, done, getBill, hr, money, person, readValues, SEED, signInCamille, signInMarc, taskOf } from "../kit.js";

hr("HR-APR-02", "approvals.md", "A large bill passes with one approval", ["listApprovals", "approveItem"], async (rig) => {
  const camille = await signInCamille(rig);
  const marc = await signInMarc(rig);
  const paul = await person(rig, marc, "Paul Renard", "member", [SEED.aurore]);
  const big = await addBill(rig, camille, SEED.aurore, "b-50000");
  const small = await addBill(rig, camille, SEED.aurore, "b-49999");
  let t = await taskOf(rig, paul, big);
  done(await approveItem(rig, paul, t.flowId, t.taskId), "approveItem", "Paul approves step 1 of the €500.00 bill");
  expect((await getBill(rig, camille, big)).stage, "the €500.00 bill stays to_approve").toBe("to_approve");
  t = await taskOf(rig, marc, big);
  done(await approveItem(rig, marc, t.flowId, t.taskId), "approveItem", "Marc approves step 2");
  expect((await getBill(rig, camille, big)).stage, "only now to_pay").toBe("to_pay");
  t = await taskOf(rig, paul, small);
  done(await approveItem(rig, paul, t.flowId, t.taskId), "approveItem", "Paul approves the €499.99 bill");
  expect((await getBill(rig, camille, small)).stage, "the €499.99 bill moves after one").toBe("to_pay");
}, {
  fixtures: {
    "b-50000": readValues({ supplier: "Papeterie Ouest", invoiceNumber: "PO-A500", total: money(50000), dueOn: "2026-12-12", iban: "BE30 0000 0000 0118" }),
    "b-49999": readValues({ supplier: "Papeterie Ouest", invoiceNumber: "PO-A499", total: money(49999), dueOn: "2026-12-12", iban: "BE30 0000 0000 0118" }),
  },
});
