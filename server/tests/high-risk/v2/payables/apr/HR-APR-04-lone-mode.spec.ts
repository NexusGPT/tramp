/**
 * HR-APR-04, docs/spec/approvals.md section 9: "Lone mode blocks a one-person company":
 * "In an organisation with only Marc, Marc approves his own €700.00 bill; it moves to `to_pay` and the panel says
 * 'You approve alone'."
 *
 * Red on the stubs: listApprovals answers 501 not_built.
 * Fails on a built service if: the own-item rule blocks the only person of an organisation.
 */
import { expect } from "vitest";
import { addBill, approveItem, done, freshEmail, getBill, hr, money, readValues, taskOf } from "../kit.js";

hr("HR-APR-04", "approvals.md", "Lone mode blocks a one-person company", ["listApprovals", "getApprovalFlow", "approveItem"], async (rig) => {
  const solo = await rig.signUp({ email: freshEmail("marc-solo"), personName: "Marc Solo", organisationName: "Solo Conseil", firstEntityName: "Solo Conseil" });
  const entityId = solo.me.entitiesInScope[0]!.id;
  const billId = await addBill(rig, solo, entityId, "solo-70000");
  const t = await taskOf(rig, solo, billId);
  // A new supplier's first bill always carries new_bank_account (add-bill.ts), so the approve passes the warnings shown.
  const shown = (await getBill(rig, solo, billId)).warnings;
  done(await approveItem(rig, solo, t.flowId, t.taskId, shown), "approveItem", "Marc, alone, approves his own €700.00 bill, its warnings shown");
  expect((await getBill(rig, solo, billId)).stage, "it moves to to_pay").toBe("to_pay");
  const flow = await rig.call("GET", `/v1/approvals/${t.flowId}`, { token: solo.token });
  expect(flow.text, "the panel says 'You approve alone'").toContain("You approve alone");
}, { fixtures: { "solo-70000": readValues({ supplier: "Papeterie Ouest", invoiceNumber: "SOLO-700", total: money(70000), dueOn: "2026-12-12", iban: "BE30 0000 0000 0118" }) } });
