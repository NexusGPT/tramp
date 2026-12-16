/**
 * HR-CASH-04, docs/spec/cash-forecast.md section 9, row "A person approves their own top-up":
 * "Camille starts a €4,379.45 transfer in a team; her approval answers `not_allowed` (spine 4 rule)."
 *
 * Red on the stubs: listCashAccounts answers 501 not_built.
 * Positive control: Marc approves it.
 */
import { approveItem, done, flowOf, flowTasks, hr, refused, signInCamille, signInMarc } from "../kit.js";
import { cashAccount, topUp } from "./cash.js";

hr("HR-CASH-04", "cash-forecast.md", "A person approves their own top-up", ["listCashAccounts", "startCashTransfer", "listApprovals", "getApprovalFlow", "approveItem"], async (rig) => {
  const marc = await signInMarc(rig);
  const camille = await signInCamille(rig);
  const transferId = await topUp(rig, camille, await cashAccount(rig, marc, "2204"));
  const flowId = await flowOf(rig, marc, transferId);
  const taskId = (await flowTasks(rig, marc, flowId)).tasks[0]!;
  refused(await approveItem(rig, camille, flowId, taskId), "not_allowed", "Camille approves her own top-up");
  done(await approveItem(rig, marc, flowId, taskId), "approveItem", "control: Marc approves it");
});
