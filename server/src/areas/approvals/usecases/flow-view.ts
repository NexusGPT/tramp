import type { Session } from "../../../ports/context.js";
import { billFlowView, billMayAct } from "../bill/chain.js";
import { chainInputFor, chainOf, loadBillContext, sqlOn, warningsFor, whyNotYou } from "../bill/v1.js";
import { scopedApprovalBill } from "../bill/approval-total.js";
import { WORDS } from "../domain/constants.js";
import { panelOf, type Panel } from "../domain/panel.js";
import type { Q } from "../domain/subjects.js";
import { decisionsOf } from "../store/decisions.js";
import type { Flow, Task } from "../store/flows.js";
import { whoActs } from "../engine/decide.js";
import { peopleOf } from "../store/people.js";

/**
 * The answer of getApprovalFlow (approvals.md section 6, frozen by this part): the flow, its tasks in position order,
 * every decision (a reset one shows state `reset`), the panel of APR-54, and the subject's card with its warnings.
 */
export interface FlowAnswer {
  flow: Flow;
  tasks: Task[];
  approvals: Array<{ personId: string; onBehalfOf: string; taskId: string | null; step: number; verdict: string; state: string; reason: string | null; at: string }>;
  panel: Panel;
  subject: { type: string; id: string; amount: Flow["amount"]; warnings: string[] };
}

/** May this person act on the engine flow's waiting step now? The very checks of a decision (engine/decide.ts whoActs), read-only. */
export async function engineMayAct(db: Q, flow: Flow, tasks: readonly Task[], personId: string, today: string): Promise<boolean> {
  if (flow.state !== "pending") return false;
  const current = tasks.filter((t) => t.state === "waiting").sort((a, b) => a.position - b.position)[0];
  if (current === undefined) return false;
  return !("refusal" in (await whoActs(db, flow, tasks, current, personId, today)));
}

export async function flowAnswer(db: Q, session: Session, flow: Flow, tasks: Task[], today: string): Promise<FlowAnswer> {
  const people = await peopleOf(db, session.organisationId);
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? "someone outside the organisation";
  const me = session.personId;
  const bill = flow.subjectType === "bill" && tasks.every((t) => t.nodeId.startsWith("version-1-step-")) && tasks.length > 0 && session.entityIds.includes(flow.entityId);
  if (bill) {
    const sql = sqlOn(db);
    const { bill: b, why } = await scopedApprovalBill(db, session, flow.subjectId);
    const c = await loadBillContext(sql, session, [b]);
    const input = chainInputFor(c, b);
    const view = billFlowView(input);
    const rows = c.approvals.get(b.id) ?? [];
    const may = billMayAct(input, me);
    const acts = rows.filter((r) => !r.reset).map((r) => ({ position: r.step - 1, personId: r.personId, verdict: r.verdict, at: r.at }));
    const panel = panelOf({
      mode: flow.mode, modeText: why === null ? view.modeText : view.modeText === null ? why : `${view.modeText}. ${why}`, acts, nameOf,
      tasks: tasks.map((t) => ({ position: t.position, state: t.state, eligibleIds: t.eligibleIds, label: view.steps[t.position]?.label ?? null })),
      you: { mayApprove: may, mayReject: may, mayAskChanges: may, whyNot: may ? null : whyNotYou(chainOf(input), input, me) },
    });
    const taskAt = (step: number) => tasks.find((t) => t.position === step - 1)?.id ?? null;
    const approvals = rows.map((r) => ({ personId: r.personId, onBehalfOf: r.personId, taskId: taskAt(r.step), step: r.step, verdict: r.verdict, state: r.reset ? "reset" : r.verdict, reason: null, at: r.at }));
    return { flow, tasks, approvals, panel, subject: { type: "bill", id: b.id, amount: flow.amount, warnings: [...warningsFor(c, b)] } };
  }
  const decisions = await decisionsOf(db, session.organisationId, tasks.map((t) => t.id));
  const posOf = (taskId: string) => tasks.find((t) => t.id === taskId)?.position ?? 0;
  const may = await engineMayAct(db, flow, tasks, me, today);
  const modeText = flow.mode === "alone" ? WORDS.alone : flow.mode === "blocked_needs_approver" ? WORDS.needsApprover : flow.mode === "blocked_needs_second_finance_lead" ? WORDS.needsFinanceLead : null;
  const live = decisions.filter((d) => d.round === flow.round);
  const panel = panelOf({
    mode: flow.mode, modeText, nameOf,
    acts: live.map((d) => ({ position: posOf(d.taskId), personId: d.personId, verdict: d.verdict, at: d.at })),
    tasks: tasks.map((t) => ({ position: t.position, state: t.state, eligibleIds: t.eligibleIds, label: null })),
    you: { mayApprove: may, mayReject: may, mayAskChanges: may, whyNot: may ? null : "not_your_step" },
  });
  const approvals = decisions.map((d) => ({
    personId: d.personId, onBehalfOf: d.onBehalfOf, taskId: d.taskId, step: posOf(d.taskId) + 1, verdict: d.verdict, state: d.round < flow.round ? "reset" : d.verdict, reason: d.reason, at: d.at,
  }));
  return { flow, tasks, approvals, panel, subject: { type: flow.subjectType, id: flow.subjectId, amount: flow.amount, warnings: [] } };
}
