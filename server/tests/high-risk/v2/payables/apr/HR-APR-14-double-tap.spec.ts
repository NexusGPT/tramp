/**
 * HR-APR-14, docs/spec/approvals.md section 9: "A double tap writes two approvals":
 * "Two approve calls on the same task: one succeeds, the other answers `conflict`; one `approval` row."
 *
 * Red on the stubs: listApprovals answers 501 not_built.
 * Fails on a built service if: approveItem has no once-only guard per task.
 */
import { expect } from "vitest";
import { approveItem, count, getBill, hr, lit, refused, SEED, signInCamille, taskOf } from "../kit.js";

hr("HR-APR-14", "approvals.md", "A double tap writes two approvals", ["listApprovals", "approveItem"], async (rig) => {
  const camille = await signInCamille(rig);
  const bill = await getBill(rig, camille, SEED.bill.delvaux);
  const t = await taskOf(rig, camille, SEED.bill.delvaux);
  const [x, y] = await Promise.all([approveItem(rig, camille, t.flowId, t.taskId, bill.warnings), approveItem(rig, camille, t.flowId, t.taskId, bill.warnings)]);
  expect([x.status, y.status].sort(), `one succeeds, one conflicts: ${x.status} ${x.text.slice(0, 120)} | ${y.status} ${y.text.slice(0, 120)}`).toEqual([200, 409]);
  refused(x.status === 409 ? x : y, "conflict", "the second tap");
  expect(count(rig, `SELECT count(*) FROM approval WHERE bill_id = ${lit(SEED.bill.delvaux)}`), "one approval row").toBe(1);
});
