/**
 * HR-APR-10, docs/spec/approvals.md section 9: "A changed bank account keeps its approvals":
 * "Delvaux's bill, approved at step 1, gets a new IBAN; the approval shows `reset`, step 1 waits again, Pay stays
 * absent."
 *
 * Red on the stubs: listApprovals answers 501 not_built.
 * Fails on a built service if: a bank account change keeps the given approvals, or Pay is offered.
 */
import { expect } from "vitest";
import { approveItem, call, done, getBill, hr, refused, SEED, signInCamille, signInMarc, taskOf, flowTasks } from "../kit.js";

hr("HR-APR-10", "approvals.md", "A changed bank account keeps its approvals", ["listApprovals", "approveItem", "getApprovalFlow"], async (rig) => {
  const camille = await signInCamille(rig);
  const marc = await signInMarc(rig);
  const bill = await getBill(rig, camille, SEED.bill.delvaux);
  const t = await taskOf(rig, camille, SEED.bill.delvaux);
  done(await approveItem(rig, camille, t.flowId, t.taskId, bill.warnings), "approveItem", "Camille approves step 1");
  done(await call(rig, marc, "correctBill", { params: { billId: SEED.bill.delvaux }, body: { iban: "BE44 0000 0000 1199" } }), "correctBill", "the bill gets a new IBAN");
  const { flow } = await flowTasks(rig, marc, t.flowId);
  expect(flow.text, "the approval shows reset").toContain("reset");
  const after = await getBill(rig, camille, SEED.bill.delvaux);
  expect([after.stage, after.approval.currentStep], "step 1 waits again").toEqual(["to_approve", 1]);
  refused(await call(rig, marc, "createPaymentOrder", { params: { billId: SEED.bill.delvaux }, body: {} }), "not_allowed", "Pay stays absent");
});
