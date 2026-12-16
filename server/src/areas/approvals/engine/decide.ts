import { ApiFailure } from "../../../ports/http.js";
import { stepMet } from "../domain/rules.js";
import type { Q } from "../domain/subjects.js";
import { decisionsOf, writeDecision, type Decision, type Verdict } from "../store/decisions.js";
import { setFlow, setTask, type Flow, type FlowState, type Task } from "../store/flows.js";
import { assistantsOf, delegatesToday } from "../store/people.js";

/**
 * One person's decision on the waiting task of an engine flow (APR-48), inside the caller's transaction with the
 * flow row locked: two taps at once are serialised, and the second meets the first's decision (conflict).
 * Who may act (rules 1 and 13): one of the task's people, or their active delegate; never the item's creator or
 * requester (unless alone, rule 4); an acts_for assistant is never one of them.
 */
export interface DecideInput {
  flow: Flow;
  tasks: readonly Task[];
  taskId: string;
  actorId: string;
  verdict: Verdict;
  reason: string | null;
  asException: boolean;
  /** A bill's warnings on screen (checked by the caller against the bill's own). */
  warningsShown?: readonly string[];
  now: string;
  today: string;
}
export interface DecideOutcome {
  task: Task;
  onBehalfOf: string;
  /** Set when this decision ended the flow. */
  ended: FlowState | null;
}

const refuse = (code: "not_allowed" | "conflict", message: string) => new ApiFailure(code, message);

export async function decideOnEngine(db: Q, input: DecideInput): Promise<DecideOutcome> {
  const { flow, actorId } = input;
  const task = input.tasks.find((t) => t.id === input.taskId);
  if (task === undefined) throw new ApiFailure("not_found", "no such record");
  if (flow.state !== "pending") throw refuse("conflict", `this approval is ${flow.state}: nothing waits`);
  if (task.state !== "waiting") throw refuse("conflict", `this step is ${task.state}`);
  const current = input.tasks.filter((t) => t.state === "waiting").sort((a, b) => a.position - b.position)[0];
  if (current?.id !== task.id) throw refuse("conflict", "an earlier step still waits");
  const who = await whoActs(db, flow, input.tasks, task, actorId, input.today);
  if ("refusal" in who) throw refuse(who.refusal.code, who.refusal.message);
  const { onBehalfOf, earlier } = who;
  const place = { organisationId: flow.organisationId, entityId: flow.entityId, subjectType: flow.subjectType, subjectId: flow.subjectId, position: task.position, warningsShown: input.warningsShown };
  await writeDecision(db, place, { taskId: task.id, flowId: flow.id, personId: actorId, onBehalfOf, verdict: input.verdict, round: flow.round, reason: input.reason, asException: input.asException, at: input.now });

  const closeRest = async (state: "skipped" | "reset") => {
    for (const t of input.tasks) if (t.id !== task.id && t.state === "waiting") await setTask(db, t.id, { state });
  };
  if (input.verdict === "rejected" || input.verdict === "changes_requested") {
    const taskState = input.verdict === "rejected" ? "rejected" : "reset";
    await setTask(db, task.id, { state: taskState });
    await closeRest(input.verdict === "rejected" ? "skipped" : "reset");
    await setFlow(db, flow.id, { state: input.verdict, decidedAt: input.now });
    return { task: { ...task, state: taskState }, onBehalfOf, ended: input.verdict };
  }
  const approvedFor = [...earlier.filter((d) => d.verdict === "approved").map((d) => d.onBehalfOf), onBehalfOf];
  if (!stepMet(task.kind, task.minCount, task.eligibleIds, approvedFor)) return { task, onBehalfOf, ended: null };
  await setTask(db, task.id, { state: "approved" });
  const left = input.tasks.filter((t) => t.id !== task.id && t.state === "waiting");
  if (left.length > 0) return { task: { ...task, state: "approved" }, onBehalfOf, ended: null };
  await setFlow(db, flow.id, { state: "approved", decidedAt: input.now });
  return { task: { ...task, state: "approved" }, onBehalfOf, ended: "approved" };
}

/**
 * Who may act on the waiting task, and for whom (rules 1 and 13, APR-26): not an outside or wait step; never the
 * item's creator or requester (unless alone); one of the task's people, or their delegate inside the delegation's
 * dates, never someone who acts for the requester (acts_for); and one person gives one step of an item: whoever
 * approved another step of this round, themselves or as a delegate, is refused.
 */
export async function whoActs(db: Q, flow: Flow, tasks: readonly Task[], task: Task, actorId: string, today: string): Promise<{ onBehalfOf: string; earlier: Decision[] } | { refusal: { code: "not_allowed" | "conflict"; message: string } }> {
  const no = (message: string, code: "not_allowed" | "conflict" = "not_allowed") => ({ refusal: { code, message } });
  if (task.kind === "external" || task.kind === "wait") return no("this step is answered by the outside system or its event, not by a person");
  if (flow.mode !== "alone" && (actorId === flow.creatorId || actorId === flow.requesterId)) return no("You added this item: someone else approves it.");
  if ((await assistantsOf(db, flow.organisationId, flow.requesterId)).includes(actorId)) return no("You act for the person who asked: someone else approves it.");
  let onBehalfOf = task.eligibleIds.includes(actorId) ? actorId : null;
  if (onBehalfOf === null) {
    const delegates = await delegatesToday(db, flow.organisationId, task.eligibleIds, today);
    onBehalfOf = task.eligibleIds.find((p) => (delegates.get(p) ?? []).includes(actorId)) ?? null;
  }
  if (onBehalfOf === null) return no("This step is for someone else.");
  const all = (await decisionsOf(db, flow.organisationId, tasks.map((t) => t.id))).filter((d) => d.round === flow.round);
  const earlier = all.filter((d) => d.taskId === task.id);
  if (earlier.some((d) => d.personId === actorId || d.onBehalfOf === onBehalfOf)) return no("This step is already approved by you.", "conflict");
  const mine = (d: Decision) => d.verdict === "approved" && (d.personId === actorId || d.onBehalfOf === onBehalfOf);
  if (flow.mode !== "alone" && all.some((d) => d.taskId !== task.id && mine(d))) return no("You approved another step of this item: each step is another person.");
  return { onBehalfOf, earlier };
}
