/**
 * HR-APR-03, docs/spec/approvals.md section 9: "The €500 second approval comes from the bill's creator":
 * "Marc adds a €700.00 bill while he is the only finance lead and Camille is a member; Marc's approve at step 2
 * answers `not_allowed` and the panel says 'needs a second finance lead'."
 *
 * Red on the stubs: listApprovals answers 501 not_built.
 * Fails on a built service if: the creator gives the second approval when no other finance lead exists.
 */
import { expect } from "vitest";
import { addBill, approveItem, flowOf, flowTasks, getBill, hr, money, readValues, refused, SEED, signInCamille, signInMarc, taskOf, done } from "../kit.js";

hr("HR-APR-03", "approvals.md", "The €500 second approval comes from the bill's creator", ["listApprovals", "getApprovalFlow", "approveItem"], async (rig) => {
  const marc = await signInMarc(rig);
  const camille = await signInCamille(rig);
  const billId = await addBill(rig, marc, SEED.aurore, "m-70000");
  const t1 = await taskOf(rig, camille, billId);
  done(await approveItem(rig, camille, t1.flowId, t1.taskId), "approveItem", "Camille approves step 1");
  const flowId = await flowOf(rig, marc, billId);
  const { tasks } = await flowTasks(rig, marc, flowId);
  refused(await approveItem(rig, marc, flowId, tasks[tasks.length - 1]!), "not_allowed", "Marc approves step 2 of his own bill");
  expect((await flowTasks(rig, marc, flowId)).flow.text, "the panel says it needs a second finance lead").toContain("needs a second finance lead");
  expect((await getBill(rig, camille, billId)).stage, "the bill stays to_approve").toBe("to_approve");
}, { fixtures: { "m-70000": readValues({ supplier: "Papeterie Ouest", invoiceNumber: "PO-M700", total: money(70000), dueOn: "2026-12-12", iban: "BE30 0000 0000 0118" }) } });
