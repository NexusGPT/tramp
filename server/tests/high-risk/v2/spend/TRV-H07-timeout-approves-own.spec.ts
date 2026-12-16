/**
 * Protects docs/spec/travel.md section 9, row 7 "A timeout approves the requester's own item":
 * "With a 2-day timeout on, Camille's own hotel request in a flow where she is the only approver must not be approved
 * by the job on 19 Nov 2026."
 *
 * Two flows of approvals.md are written as the engine would hold them: Camille's own request whose one task names
 * only Camille, and Julien's request whose one task names Camille; both tasks time out on 18 Nov. The approvals and
 * travel jobs run on 19 Nov.
 * Fails first on: the stub (getTrip answers 501).
 * Fails on the built service if: Camille's own flow or task becomes `approved`.
 * Positive control: the job acts on Julien's timed-out task (it leaves `waiting`), so the timeout runs at all.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { gate, group, insert, lit, person, requireServed, RIG_TIMEOUT_MS, row, runAreaJobs, startSpendRig, TEST_TIMEOUT_MS, tid } from "./kit.js";
import { createTrip } from "./trips.js";
import type { Rig } from "./kit.js";

const GATE = gate(["approveItem", "createTrip", "getTrip", "v2-approvals", "v2-travel"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("trvh07", { envExtra: { TRAMP_TODAY: "2026-11-19" } });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-035 TRV 7: the 2-day timeout never approves Camille's own hotel request", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const julien = await person(rig, g.marc, "Julien Peeters", "member", [g.aurore]);
  await requireServed(rig, g.camille, ["getTrip", "approveItem"]);
  const own = await createTrip(rig, g.camille, { entityId: g.aurore, name: "Paris hotel", startDate: "2026-11-24", endDate: "2026-11-25", city: "Paris", submit: true });
  const other = await createTrip(rig, julien, { entityId: g.aurore, name: "Lyon hotel", startDate: "2026-11-24", endDate: "2026-11-25", city: "Lyon", submit: true });
  const versionOf = (subject: string) => rig.sql(`SELECT policy_version_id FROM approval_flow WHERE subject_id = ${lit(subject)}`)[0]?.[0];
  const pv = versionOf(own.purchaseRequestId!) ?? versionOf(other.purchaseRequestId!);
  expect(pv, "the engine opened a flow with a policy version").toBeTruthy();
  rig.sql(`DELETE FROM approval_task WHERE flow_id IN (SELECT id FROM approval_flow WHERE subject_id IN (${lit(own.purchaseRequestId!)}, ${lit(other.purchaseRequestId!)}))`);
  rig.sql(`DELETE FROM approval_flow WHERE subject_id IN (${lit(own.purchaseRequestId!)}, ${lit(other.purchaseRequestId!)})`);

  const flow = (n: number, subject: string, requester: string) =>
    row("approval_flow", { id: tid("aflw", n), organisationId: g.org, entityId: g.aurore, subjectType: "purchase_request", subjectId: subject, policyVersionId: pv, round: 1, state: "pending", mode: "team", requesterId: requester, creatorId: requester, amount: { cents: 17200, currency: "EUR" }, budgetSnapshot: null, submittedAt: "2026-11-16T09:00:00+01:00", decidedAt: null });
  const task = (n: number, flowId: string) =>
    row("approval_task", { id: tid("atsk", n), organisationId: g.org, flowId, nodeId: "step-1", position: 1, kind: "approver", minCount: 1, eligibleIds: [g.camille.personId], ownerId: g.camille.personId, deadline: null, onOverdue: "nothing", overdue: false, overdueHandledAt: null, timeoutAt: "2026-11-18T09:00:00+01:00", state: "waiting", escalatedAt: null, waitsFor: null, aiFindings: null, outside: null });
  insert(rig, flow(1, own.purchaseRequestId!, g.camille.personId), task(1, tid("aflw", 1)), flow(2, other.purchaseRequestId!, julien.personId), task(2, tid("aflw", 2)));

  await runAreaJobs(rig, "approvals", "2026-11-19");
  await runAreaJobs(rig, "travel", "2026-11-19");
  expect(rig.sql(`SELECT state FROM approval_task WHERE id = ${lit(tid("atsk", 2))}`)[0]?.[0], "control: the timeout acts on Julien's task").not.toBe("waiting");
  expect(rig.sql(`SELECT state FROM approval_task WHERE id = ${lit(tid("atsk", 1))}`)[0]?.[0], "Camille's own task is not approved").not.toBe("approved");
  expect(rig.sql(`SELECT state FROM approval_flow WHERE id = ${lit(tid("aflw", 1))}`)[0]?.[0], "Camille's own request is not approved").not.toBe("approved");
});
