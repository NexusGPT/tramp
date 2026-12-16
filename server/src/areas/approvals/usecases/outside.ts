import { z } from "zod";
import type { UseCaseContext } from "../../../ports/context.js";
import { ApiFailure } from "../../../ports/http.js";
import { tellSubject } from "./tell-subject.js";
import { afterCommit } from "./after-commit.js";
import { setFlow, setTask, type Task } from "../store/flows.js";
import { callOf, parsed } from "./common.js";
import { onFlow } from "./tasks.js";

/**
 * The outside steps of a flow (approvals.md W4 "external"): an outside system sets the step's status and answers it
 * (approve, reject, request a revision); the answer moves the flow like a person's decision. And the AI overrule.
 */
const OutsideAnswer = z.object({ action: z.enum(["approve", "reject", "request_revision"]), note: z.string().max(500).nullable().default(null) }).strict();
const OutsideStatus = z.object({ status: z.string().min(1).max(60), statusDetail: z.string().max(500).nullable().default(null), url: z.string().url().nullable().default(null), recipients: z.array(z.string().min(1).max(200)).max(20).default([]), isError: z.boolean().default(false), errorActions: z.array(z.string().max(60)).max(5).default([]) }).strict();
const outsideOf = (task: Task | null): Task => {
  if (task === null || task.kind !== "external") throw new ApiFailure("conflict", "this step is not an outside step");
  return task;
};

export async function setOutsideStatus(ctx: UseCaseContext, flowId: string, taskId: string, rawBody: unknown) {
  const b = parsed(OutsideStatus, rawBody, "body");
  return onFlow(ctx, flowId, taskId, async (client, _flow, _tasks, task) => setTask(client, outsideOf(task).id, { outside: { status: b.status, statusDetail: b.statusDetail, url: b.url, recipients: b.recipients, isError: b.isError } }));
}

export async function answerOutsideStep(ctx: UseCaseContext, flowId: string, taskId: string, rawBody: unknown) {
  const b = parsed(OutsideAnswer, rawBody, "body");
  const { now, db } = callOf(ctx);
  const answer = await onFlow(ctx, flowId, taskId, async (client, flow, tasks, raw) => {
    const task = outsideOf(raw);
    if (flow.state !== "pending" || task.state !== "waiting") throw new ApiFailure("conflict", "this outside step is not waiting");
    const current = tasks.filter((t) => t.state === "waiting").sort((a, b) => a.position - b.position)[0];
    if (current?.id !== task.id) throw new ApiFailure("conflict", "an earlier step still waits");
    const state = b.action === "approve" ? "approved" : b.action === "reject" ? "rejected" : "reset";
    await setTask(client, task.id, { state, outside: { ...(task.outside ?? { statusDetail: null, url: null, recipients: [], isError: false }), status: b.action, statusDetail: b.note } });
    const left = tasks.filter((t) => t.id !== task.id && t.state === "waiting");
    const ended = state === "rejected" ? "rejected" : state === "reset" ? "changes_requested" : left.length === 0 ? "approved" : null;
    if (ended === null) return;
    for (const t of left) await setTask(client, t.id, { state: "skipped" });
    await setFlow(client, flow.id, { state: ended, decidedAt: now });
    await tellSubject(client, { organisationId: flow.organisationId, personId: null, subjectType: flow.subjectType, subjectId: flow.subjectId, flowState: ended, round: flow.round, flowId: flow.id, entityId: flow.entityId, at: now });
  });
  await afterCommit(db, now, answer.flow.subjectId);
  return answer;
}

/** An AI review only recommends (rule 12); a person overrules its findings with a reason. Without findings: conflict. */
export async function overruleAi(ctx: UseCaseContext, flowId: string, rawBody: unknown) {
  const { reason } = parsed(z.object({ reason: z.string().trim().min(1).max(500) }).strict(), rawBody, "body");
  return onFlow(ctx, flowId, null, async (client, _flow, tasks) => {
    const ai = tasks.find((t) => t.kind === "ai_clearance" && t.aiFindings !== null);
    if (ai === undefined) throw new ApiFailure("conflict", "this approval has no AI finding to overrule");
    await client.query(`UPDATE approval_task SET ai_findings = jsonb_build_object('overruled', true, 'reason', $2::text, 'findings', ai_findings) WHERE id = $1`, [ai.id, reason]);
  });
}

/** uploadOutsideDocument: the outside step's document list has no column in 0003 (approval_task.outside holds status only). */
export function outsideDocumentMissing(): never {
  throw new ApiFailure("not_built", "uploadOutsideDocument needs the documents of an outside step (approvals.md section 5, approval_task outside documents), which have no column yet");
}
