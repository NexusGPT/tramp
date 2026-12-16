import { z } from "zod";
import { notFound, type CoreDatabase } from "../../../core/index.js";
import type { Session, UseCaseContext } from "../../../ports/context.js";
import { ApiFailure } from "../../../ports/http.js";
import { requireBillApprovalGuards } from "../../../ports/v2/index.js";
import { decideBill } from "../bill/decide.js";
import { loadBillContext, sameWarnings, sqlOn, warningsFor } from "../bill/v1.js";
import { scopedApprovalBill } from "../bill/approval-total.js";
import { decideOnEngine } from "../engine/decide.js";
import type { Verdict } from "../store/decisions.js";
import type { Flow, Task } from "../store/flows.js";
import { callOf, parsed, readFlow, syncBills, withTransaction } from "./common.js";
import { flowAnswer, type FlowAnswer } from "./flow-view.js";
import { tellSubject } from "./tell-subject.js";
import { afterCommit } from "./after-commit.js";

/** approveItem, rejectItem, askChanges (APR-48): the bodies this part freezes, and the one decision path. */
const TaskId = z.string().regex(/^atsk_[0-9a-z]{6,40}$/);
export const ApproveBody = z
  .object({ taskId: TaskId, warningsShown: z.array(z.string().min(1).max(60)).max(20).default([]), checklistTicked: z.array(z.string().max(200)).max(20).default([]), asException: z.boolean().default(false), reason: z.string().trim().max(500).nullable().default(null) })
  .strict()
  .refine((b) => !b.asException || (b.reason !== null && b.reason !== ""), { message: "an approval as an exception carries its reason", path: ["reason"] });
export const ReasonBody = z.object({ taskId: TaskId, reason: z.string().trim().min(1, "a reason is required").max(500) }).strict();
export interface DecideBody {
  /** null: the step waiting now (version 1's approve, a chat button). */
  taskId: string | null;
  warningsShown: readonly string[];
  reason: string | null;
  asException: boolean;
  /** approvals.md rules 2 and 6 on a version 1 bill (step 1 opens while only step 2 lacks a finance lead). */
  widen: boolean;
}

export const isV1BillFlow = (flow: Flow, tasks: readonly Task[]) => flow.subjectType === "bill" && tasks.length > 0 && tasks.every((t) => t.nodeId.startsWith("version-1-step-"));

/** The decision inside the caller's transaction: what every route, version 1's approve and the port share. */
export async function decideIn(client: Parameters<Parameters<typeof withTransaction>[1]>[0], session: Session, clock: { now: string; today: string }, flowId: string, verdict: Verdict, body: DecideBody): Promise<void> {
  const { now, today } = clock;
  const { flow, tasks } = await readFlow(client, client, session, flowId, now, true);
  const waiting = tasks.filter((t) => t.state === "waiting").sort((a, b) => a.position - b.position)[0];
  const task = body.taskId === null ? (waiting ?? tasks[tasks.length - 1]) : tasks.find((t) => t.id === body.taskId);
  if (task === undefined) throw notFound();
  if (isV1BillFlow(flow, tasks)) {
    if (flow.state !== "pending" || task.state === "rejected") throw new ApiFailure("conflict", `this approval is ${flow.state}: nothing waits`);
    const taskIdOfStep = (step: number) => tasks.find((t) => t.position === step - 1)?.id ?? null;
    const ended = await decideBill(client, session, flow.subjectId, { verdict, warningsShown: body.warningsShown, reason: body.reason, widen: body.widen, flow: { id: flow.id, round: flow.round, taskIdOfStep } }, now);
    await syncBills(client, session, now, [flow.subjectId]);
    if (ended !== null) await tellSubject(client, { organisationId: flow.organisationId, personId: session.personId, subjectType: "bill", subjectId: flow.subjectId, flowState: ended, round: flow.round, flowId: flow.id, entityId: flow.entityId, at: now });
    return;
  }
  if (flow.subjectType === "bill" && verdict === "approved") {
    const sql = sqlOn(client);
    const { bill } = await scopedApprovalBill(client, session, flow.subjectId, true);
    const warnings = warningsFor(await loadBillContext(sql, session, [bill]), bill);
    if (!sameWarnings(body.warningsShown as typeof warnings, warnings)) throw new ApiFailure("conflict", "The warnings of this bill changed. Pull to refresh. (warnings_changed)");
    await requireBillApprovalGuards({ billId: bill.id, organisationId: session.organisationId, session, db: client });
  }
  const out = await decideOnEngine(client, { flow, tasks, taskId: task.id, actorId: session.personId, verdict, reason: body.reason, asException: body.asException, warningsShown: body.warningsShown, now, today });
  if (out.ended === "approved" || out.ended === "rejected" || out.ended === "changes_requested") {
    await tellSubject(client, { organisationId: flow.organisationId, personId: session.personId, subjectType: flow.subjectType, subjectId: flow.subjectId, flowState: out.ended, round: flow.round, flowId: flow.id, entityId: flow.entityId, at: now });
  }
}

/** The decision in its own transaction, then the flow read fresh. */
export async function decideWith(db: CoreDatabase, session: Session, clock: { now: string; today: string }, flowId: string, verdict: Verdict, body: DecideBody): Promise<FlowAnswer> {
  await withTransaction(db, (client) => decideIn(client, session, clock, flowId, verdict, body));
  const read = await readFlow(db.pool, null, session, flowId, clock.now);
  await afterCommit(db, clock.now, read.flow.subjectId);
  return flowAnswer(db.pool, session, read.flow, read.tasks, clock.today);
}

export async function approveItem(ctx: UseCaseContext, flowId: string, rawBody: unknown): Promise<FlowAnswer> {
  const b = parsed(ApproveBody, rawBody, "body");
  const { session, db, now, today } = callOf(ctx);
  return decideWith(db, session, { now, today }, flowId, "approved", { taskId: b.taskId, warningsShown: b.warningsShown, reason: b.reason, asException: b.asException, widen: true });
}
export async function rejectItem(ctx: UseCaseContext, flowId: string, rawBody: unknown, verdict: "rejected" | "changes_requested" = "rejected"): Promise<FlowAnswer> {
  const b = parsed(ReasonBody, rawBody, "body");
  const { session, db, now, today } = callOf(ctx);
  return decideWith(db, session, { now, today }, flowId, verdict, { taskId: b.taskId, warningsShown: [], reason: b.reason, asException: false, widen: true });
}
