import type { Bill, BillStage } from "@tramp/contracts";
import type { Session } from "../../../ports/context.js";
import { areaId } from "../domain/constants.js";
import type { Q } from "../domain/subjects.js";
import { flowOfSubject, insertFlow, insertTask, setFlow, setTask, tasksOf, type Flow, type FlowState, type Task } from "../store/flows.js";
import { STARTS } from "../domain/defaults.js";
import { isLegacyTree } from "../domain/tree.js";
import { defaultVersion, versionById, versionInForce, type PolicyVersion } from "../store/policies.js";
import { billFlowView, billRound } from "./chain.js";
import { chainInputFor, type BillContext } from "./v1.js";

/**
 * Bills open their flow in version 1 (submitBill), which knows nothing of version 2. This part adopts each bill the
 * first time a version 2 read meets it (to_approve, or any bill with approvals), fixing the policy version in force
 * when the bill was added (rule 9), and keeps the flow's state, round and tasks equal to version 1's rows at each
 * read. A bill under the default policy keeps version 1's chain; under an entity policy it runs the engine.
 */
const STATE_OF: Record<BillStage, FlowState> = { to_check: "changes_requested", to_approve: "pending", to_pay: "approved", paid: "approved", rejected: "rejected" };
export const isV1Rule = (v: Pick<PolicyVersion, "tree">) => JSON.stringify(v.tree).includes('"version_1_bill_rule"') || isLegacyTree(v.tree);

/** The bill's requester and creator: the person who added it, else the supplier whose bill came by mail. */
const addedBy = (bill: Bill) => bill.createdBy ?? bill.supplierId;

export async function policyForBill(db: Q, session: Session, bill: Bill): Promise<PolicyVersion> {
  return (await versionInForce(db, session.organisationId, bill.entityId, "bill", bill.createdAt)) ?? defaultVersion(db, session.organisationId, "bill", session.personId);
}

/** The flow and tasks of each bill that has one, adopted or brought in line with version 1 now. */
export async function syncBillFlows(db: Q, session: Session, bills: readonly Bill[], c: BillContext, openCustom: (bill: Bill, v: PolicyVersion) => Promise<void>): Promise<Map<string, { flow: Flow; tasks: Task[] }>> {
  const out = new Map<string, { flow: Flow; tasks: Task[] }>();
  const known = new Map<string, boolean>();
  const v1Flow = async (versionId: string) => {
    if (!known.has(versionId)) known.set(versionId, isV1Rule((await versionById(db, session.organisationId, versionId)) ?? { tree: STARTS.version_1_bill_rule }));
    return known.get(versionId) === true;
  };
  for (const bill of bills) {
    const rows = c.approvals.get(bill.id) ?? [];
    let flow = await flowOfSubject(db, session.organisationId, "bill", bill.id);
    if (flow === null && bill.stage !== "to_approve" && rows.length === 0) continue;
    if (flow === null && bill.stage === "to_check") continue;
    if (flow === null) {
      const version = await policyForBill(db, session, bill);
      if (!isV1Rule(version)) {
        await openCustom(bill, version);
        flow = await flowOfSubject(db, session.organisationId, "bill", bill.id);
        if (flow !== null) out.set(bill.id, { flow, tasks: await tasksOf(db, session.organisationId, [flow.id]) });
        continue;
      }
      flow = {
        id: areaId("flow"), organisationId: session.organisationId, entityId: bill.entityId, subjectType: "bill", subjectId: bill.id, policyVersionId: version.id,
        round: 1, state: "pending", mode: "team", requesterId: addedBy(bill), creatorId: addedBy(bill), amount: bill.total, budgetSnapshot: null, submittedAt: bill.createdAt, decidedAt: null,
      };
      await insertFlow(db, flow);
    }
    let tasks = await tasksOf(db, session.organisationId, [flow.id]);
    if (!(await v1Flow(flow.policyVersionId))) {
      out.set(bill.id, { flow, tasks });
      continue; // an engine flow (entity policy): its tasks are the engine's
    }
    if (tasks.some((t) => !t.nodeId.startsWith("version-1-step-"))) {
      tasks = await intoMirrorForm(db, tasks);
      // the seed wrote Camille as the Delvaux flow's creator; the bill's own creator (or its supplier, by mail) is it
      await db.query(`UPDATE approval_flow SET requester_id = $2, creator_id = $2 WHERE id = $1`, [flow.id, addedBy(bill)]);
      flow = { ...flow, requesterId: addedBy(bill), creatorId: addedBy(bill) };
    }
    const view = billFlowView(chainInputFor(c, bill));
    const round = billRound(rows);
    const state = STATE_OF[bill.stage];
    if (flow.round !== round || flow.state !== state || flow.mode !== view.mode) {
      const decidedAt = state === "pending" ? null : (flow.decidedAt ?? new Date().toISOString());
      await setFlow(db, flow.id, { round, state, mode: view.mode, decidedAt });
      flow = { ...flow, round, state, mode: view.mode, decidedAt };
    }
    const synced: Task[] = [];
    for (const step of view.steps) {
      const t = tasks.find((x) => x.position === step.position);
      if (t === undefined) {
        const fresh: Task = {
          id: areaId("task"), organisationId: session.organisationId, flowId: flow.id, nodeId: `version-1-step-${step.position + 1}`, position: step.position, kind: "require_any",
          minCount: null, eligibleIds: step.eligible, ownerId: null, deadline: null, onOverdue: null, overdueHandledAt: null, timeoutAt: null, state: step.status,
          escalatedAt: null, waitsFor: null, aiFindings: null, outside: null,
        };
        await insertTask(db, fresh);
        synced.push(fresh);
      } else if (t.state !== step.status || t.eligibleIds.join() !== step.eligible.join()) {
        await setTask(db, t.id, { state: step.status, eligibleIds: step.eligible });
        synced.push({ ...t, state: step.status, eligibleIds: step.eligible });
      } else synced.push(t);
    }
    for (const t of tasks.filter((x) => x.position >= view.steps.length && x.state !== "skipped")) {
      await setTask(db, t.id, { state: "skipped" });
      synced.push({ ...t, state: "skipped" });
    }
    out.set(bill.id, { flow, tasks: synced.sort((a, b) => a.position - b.position) });
  }
  return out;
}

/**
 * A bill flow another part wrote in the first form (the seeded Delvaux flow: node "step-1", position 1): its tasks,
 * in their order, become the mirror's steps (node version-1-step-N, position N-1). Ids stay, so a task id another
 * part holds still answers.
 */
async function intoMirrorForm(db: Q, tasks: Task[]): Promise<Task[]> {
  const ordered = [...tasks].sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
  const out: Task[] = [];
  for (const [i, t] of ordered.entries()) {
    await db.query(`UPDATE approval_task SET node_id = $2, position = $3, kind = 'require_any' WHERE id = $1`, [t.id, `version-1-step-${i + 1}`, i]);
    out.push({ ...t, nodeId: `version-1-step-${i + 1}`, position: i, kind: "require_any" });
  }
  return out;
}
