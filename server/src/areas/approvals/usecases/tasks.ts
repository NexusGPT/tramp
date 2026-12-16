import { z } from "zod";
import { notFound } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/context.js";
import { ApiFailure } from "../../../ports/http.js";
import { areaPort } from "../../../ports/v2/index.js";
import { areaId, MANUAL_REMIND_MIN_HOURS } from "../domain/constants.js";
import { insertTask, setTask, type Flow, type Task } from "../store/flows.js";
import { callOf, parsed, readFlow, withTransaction } from "./common.js";
import { decideWith, isV1BillFlow } from "./decide.js";
import { flowAnswer, type FlowAnswer } from "./flow-view.js";

/**
 * The step actions of a flow: remind, add a step, choose or reassign an approver, answer a form, and the outside
 * steps (an outside system's status and answer). A bill under version 1's rule keeps its two fixed steps: adding,
 * reassigning or choosing there answers conflict (give the entity a bill policy instead). Outside steps: outside.ts.
 */
const PER = z.string().regex(/^per_[0-9a-z]{6,40}$/);
const TASK = z.string().regex(/^atsk_[0-9a-z]{6,40}$/);
const AddBody = z.object({ position: z.number().int().min(0).max(100), kind: z.enum(["require_all", "require_any"]), personIds: z.array(PER).min(1).max(50), reason: z.string().trim().min(1).max(500) }).strict();

type Edit = (client: Parameters<Parameters<typeof withTransaction>[1]>[0], flow: Flow, tasks: Task[], task: Task | null) => Promise<void>;
export async function onFlow(ctx: UseCaseContext, flowId: string, taskId: string | null, edit: Edit): Promise<FlowAnswer> {
  const { session, db, now, today } = callOf(ctx);
  await withTransaction(db, async (client) => {
    const { flow, tasks } = await readFlow(client, client, session, flowId, now, true);
    const task = taskId === null ? null : (tasks.find((t) => t.id === taskId) ?? null);
    if (taskId !== null && task === null) throw notFound();
    await edit(client, flow, tasks, task);
  });
  const read = await readFlow(db.pool, null, session, flowId, now);
  return flowAnswer(db.pool, session, read.flow, read.tasks, today);
}
const pendingEngine = (flow: Flow, tasks: Task[]) => {
  if (flow.state !== "pending") throw new ApiFailure("conflict", `this approval is ${flow.state}`);
  if (isV1BillFlow(flow, tasks)) throw new ApiFailure("conflict", "a bill under version 1's rule keeps its two steps: give the entity a bill policy to change them");
};

export async function remindApprovers(ctx: UseCaseContext, flowId: string, rawBody: unknown) {
  const { taskId } = parsed(z.object({ taskId: TASK }).strict(), rawBody, "body");
  const { session, now } = callOf(ctx);
  const sent: string[] = [];
  const answer = await onFlow(ctx, flowId, taskId, async (client, flow, _tasks, task) => {
    if (task?.state !== "waiting") throw new ApiFailure("conflict", "this step is not waiting");
    for (const personId of task.eligibleIds) {
      const last = await client.query<{ n: string }>(`SELECT count(*)::text AS n FROM approval_reminder WHERE task_id = $1 AND person_id = $2 AND kind = 'manual' AND sent_at > $3::timestamptz - make_interval(hours => $4)`, [task.id, personId, now, MANUAL_REMIND_MIN_HOURS]);
      if (last.rows[0]?.n !== "0") continue;
      const notice = await areaPort("notices").send({ organisationId: flow.organisationId, entityId: flow.entityId, recipientPersonId: personId, kind: "approval_needed", subjectType: flow.subjectType, subjectId: flow.subjectId, facts: { who: flow.subjectId, amount: flow.amount, flowId: flow.id, taskId: task.id }, dedupeKey: `approval-remind:${task.id}:${personId}:${now.slice(0, 13)}` });
      await client.query(`INSERT INTO approval_reminder (id, organisation_id, task_id, person_id, kind, sent_by, notice_id, sent_at) VALUES ($1, $2, $3, $4, 'manual', $5, $6, $7)`, [areaId("reminder"), flow.organisationId, task.id, personId, session.personId, notice.noticeId, now]);
      sent.push(personId);
    }
  });
  return { ...answer, reminded: sent };
}

export async function addApprovalStep(ctx: UseCaseContext, flowId: string, rawBody: unknown) {
  const b = parsed(AddBody, rawBody, "body");
  return onFlow(ctx, flowId, null, async (client, flow, tasks) => {
    pendingEngine(flow, tasks);
    const people = b.personIds.filter((p) => p !== flow.creatorId && p !== flow.requesterId);
    if (people.length === 0) throw new ApiFailure("invalid", "personIds: the item's creator and requester never approve it", { fields: [{ path: "/body/personIds", problem: "only the creator or requester" }] });
    const position = Math.min(b.position, tasks.length);
    for (const t of [...tasks].filter((x) => x.position >= position).sort((x, y) => y.position - x.position)) await client.query(`UPDATE approval_task SET position = position + 1 WHERE id = $1`, [t.id]);
    await insertTask(client, { id: areaId("task"), organisationId: flow.organisationId, flowId: flow.id, nodeId: `added-${position + 1}`, position, kind: b.kind, minCount: null, eligibleIds: people, ownerId: null, deadline: null, onOverdue: null, overdueHandledAt: null, timeoutAt: null, state: "waiting", escalatedAt: null, waitsFor: null, aiFindings: null, outside: null });
  });
}

/** chooseApprover: one of the step's people takes it (owner). reassignTask: a finance lead hands the step to one person. */
export async function pickApprover(ctx: UseCaseContext, flowId: string, taskId: string, rawBody: unknown, how: "choose" | "reassign") {
  const { personId } = parsed(z.object({ personId: PER }).strict(), rawBody, "body");
  const { session } = callOf(ctx);
  return onFlow(ctx, flowId, taskId, async (client, flow, tasks, task) => {
    pendingEngine(flow, tasks);
    if (task?.state !== "waiting") throw new ApiFailure("conflict", "this step is not waiting");
    if (personId === flow.creatorId || personId === flow.requesterId) throw new ApiFailure("not_allowed", "the item's creator and requester never approve it");
    if (how === "choose") {
      if (!task.eligibleIds.includes(personId) || (!task.eligibleIds.includes(session.personId) && session.access.role !== "finance_lead")) throw new ApiFailure("not_allowed", "the approver is chosen among the step's people, by one of them");
      return setTask(client, task.id, { ownerId: personId });
    }
    return setTask(client, task.id, { eligibleIds: [personId], ownerId: personId });
  });
}

export async function answerForm(ctx: UseCaseContext, flowId: string, taskId: string, rawBody: unknown) {
  const { answers } = parsed(z.object({ answers: z.record(z.string().max(80), z.unknown()) }).strict(), rawBody, "body");
  const { session, db, now, today } = callOf(ctx);
  return decideWith(db, session, { now, today }, flowId, "approved", { taskId, warningsShown: [], reason: JSON.stringify(answers).slice(0, 500), asException: false, widen: true });
}
