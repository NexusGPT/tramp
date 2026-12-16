import { APPROVER_ROLES } from "@tramp/contracts";
import { areaId } from "../domain/constants.js";
import { eligibleFor } from "../domain/rules.js";
import type { Q, SubjectRow } from "../domain/subjects.js";
import { nodesOf, type PolicyNode } from "../domain/tree.js";
import { insertFlow, insertTask, type Flow, type Task } from "../store/flows.js";
import { assistantsOf, isLone, peopleOf } from "../store/people.js";
import type { PolicyVersion } from "../store/policies.js";
import { addDays, fallbackGroup, namedBy, nodeApplies, type ResolveInput } from "./resolve.js";

/**
 * Opens the flow of one subject on a policy version (APR-04): one task per node that applies, all waiting, acted on
 * in position order. The people of each task are fixed now (rule 1, rule 15). Lone mode (rule 4) collapses every
 * policy to one approval by the one approver. No task at all: the flow is approved at once (nothing was asked).
 */
export interface OpenInput {
  organisationId: string;
  subjectType: string;
  row: SubjectRow;
  version: PolicyVersion;
  round: number;
  now: string;
  today: string;
}

function taskShape(node: PolicyNode): { kind: string; minCount: number | null; waitsFor: string | null; outside: Task["outside"] } {
  if (node.kind === "require_approval") return { kind: node.mode, minCount: node.mode === "several" ? (node.minCount ?? 2) : null, waitsFor: null, outside: null };
  if (node.kind === "external") return { kind: "external", minCount: null, waitsFor: null, outside: { status: "waiting", statusDetail: null, url: null, recipients: [], isError: false } };
  if (node.kind === "wait") return { kind: "wait", minCount: null, waitsFor: node.event, outside: null };
  return { kind: node.kind, minCount: null, waitsFor: null, outside: null };
}

export async function openFlow(db: Q, input: OpenInput): Promise<{ flow: Flow; tasks: Task[] }> {
  const { organisationId, row } = input;
  const people = await peopleOf(db, organisationId);
  const resolve: ResolveInput = { db, organisationId, row, subjectType: input.subjectType, people };
  const assistants = await assistantsOf(db, organisationId, row.requesterId);
  const fallback = await fallbackGroup(resolve);
  const lone = isLone(people) ? people.find((p) => p.status === "active" && APPROVER_ROLES[p.access.role]) : undefined;
  const nodes = nodesOf(input.version.tree).filter((n) => nodeApplies(n, resolve));
  const flowId = areaId("flow");
  const tasks: Task[] = [];
  const base = (position: number, nodeId: string) => ({
    id: areaId("task"), organisationId, flowId, nodeId, position, ownerId: null, overdueHandledAt: null, timeoutAt: null, escalatedAt: null, aiFindings: null,
  });
  if (lone !== undefined && nodes.length > 0) {
    tasks.push({ ...base(0, nodes[0]!.id), kind: "require_any", minCount: null, eligibleIds: [lone.id], deadline: null, onOverdue: null, state: "waiting", waitsFor: null, outside: null });
  } else {
    for (const node of nodes) {
      const shape = taskShape(node);
      const named = node.kind === "require_approval" || node.kind === "form" ? await namedBy(node.approvers, resolve) : [];
      const people = node.kind === "require_approval" || node.kind === "form" ? eligibleFor({ named, creatorId: row.creatorId, requesterId: row.requesterId, actsForRequester: assistants, fallback }).eligible : [];
      const deadlineDays = "deadlineDays" in node ? node.deadlineDays : undefined;
      // An AI review recommends only (rule 12): its task never blocks the flow.
      const state = node.kind === "ai_clearance" ? "skipped" : "waiting";
      tasks.push({ ...base(tasks.length, node.id), ...shape, eligibleIds: people, deadline: deadlineDays ? addDays(input.today, deadlineDays) : null, onOverdue: "onOverdue" in node ? (node.onOverdue ?? null) : null, state });
    }
  }
  const waiting = tasks.filter((t) => t.state === "waiting");
  const first = waiting[0];
  const mode: Flow["mode"] = lone !== undefined ? "alone" : first !== undefined && first.eligibleIds.length === 0 && first.kind !== "external" && first.kind !== "wait" ? "blocked_needs_approver" : "team";
  const flow: Flow = {
    id: flowId, organisationId, entityId: row.entityId, subjectType: input.subjectType, subjectId: row.id, policyVersionId: input.version.id, round: input.round,
    state: waiting.length === 0 ? "approved" : "pending", mode, requesterId: row.requesterId, creatorId: row.creatorId, amount: row.amount, budgetSnapshot: null,
    submittedAt: input.now, decidedAt: waiting.length === 0 ? input.now : null,
  };
  await insertFlow(db, flow);
  for (const t of tasks) await insertTask(db, t);
  return { flow, tasks };
}
