import { z } from "zod";
import type { Session, UseCaseContext } from "../../../ports/context.js";
import { billMayAct } from "../bill/chain.js";
import { BILL_SELECT, chainInputFor, loadBillContext, sqlOn, warningsFor, type BillRowDb } from "../bill/v1.js";
import { approvalBillsOf } from "../bill/approval-total.js";
import { INBOX_PAGE } from "../domain/constants.js";
import type { Q } from "../domain/subjects.js";
import { flowsWhere, tasksOf, type Flow, type Task } from "../store/flows.js";
import { callOf, parsed, readFlow, syncBills, withTransaction } from "./common.js";
import { isV1BillFlow } from "./decide.js";
import { engineMayAct, flowAnswer, type FlowAnswer } from "./flow-view.js";

/**
 * The approvals inbox of APR-46 and APR-47 (web and phone): one row per flow with the step waiting now, across
 * subject types. Views: `mine` (I may act now), `others` (waiting on someone else), `done` (decided), `delegated`
 * (I may act as someone's delegate). Filters: kind (subject type), entity, amount range in cents, overdue.
 */
const Query = z
  .object({
    view: z.enum(["mine", "others", "done", "delegated"]).default("mine"),
    kind: z.string().min(1).max(40).optional(),
    entityId: z.string().regex(/^ent_[0-9a-z]{6,40}$/).optional(),
    amountFrom: z.coerce.number().int().min(0).optional(),
    amountTo: z.coerce.number().int().min(0).optional(),
    overdue: z.enum(["true", "false"]).optional(),
    cursor: z.coerce.number().int().min(0).optional(),
  })
  .strict();
export interface InboxRow {
  flowId: string; taskId: string | null; subjectType: string; subjectId: string; entityId: string; title: string; amount: Flow["amount"];
  step: number | null; stepsTotal: number; state: string; warnings: string[]; deadline: string | null; overdue: boolean; submittedAt: string;
}

/** Every flow the person may read (rule 14), with its tasks, its bills brought in line first. */
export async function visibleFlows(db: Q, session: Session): Promise<Array<{ flow: Flow; tasks: Task[] }>> {
  const flows = await flowsWhere(db, session.organisationId, `entity_id = ANY($2::text[]) OR id IN (SELECT flow_id FROM approval_task WHERE $3 = ANY(eligible_ids))`, [session.entityIds, session.personId]);
  const tasks = await tasksOf(db, session.organisationId, flows.map((f) => f.id));
  return flows.map((flow) => ({ flow, tasks: tasks.filter((t) => t.flowId === flow.id) }));
}

export async function listApprovals(ctx: UseCaseContext, rawQuery: unknown): Promise<{ items: InboxRow[]; nextCursor: string | null }> {
  const q = parsed(Query, rawQuery, "query");
  const { session, db, now, today } = callOf(ctx);
  await withTransaction(db, (client) => syncBills(client, session, now, null));
  const all = await visibleFlows(db.pool, session);
  const sql = sqlOn(db.pool);
  const billIds = all.filter((x) => x.flow.subjectType === "bill" && session.entityIds.includes(x.flow.entityId)).map((x) => x.flow.subjectId);
  const bills = (await approvalBillsOf(await sql<BillRowDb>(`${BILL_SELECT} WHERE id = ANY($1::text[]) AND entity_id = ANY($2::text[])`, [billIds, session.entityIds]))).bills;
  const c = await loadBillContext(sql, session, bills);
  const rows: InboxRow[] = [];
  for (const { flow, tasks } of all) {
    const current = tasks.filter((t) => t.state === "waiting").sort((a, b) => a.position - b.position)[0] ?? null;
    const bill = flow.subjectType === "bill" ? bills.find((b) => b.id === flow.subjectId) : undefined;
    const v1 = isV1BillFlow(flow, tasks) && bill !== undefined;
    const mine = flow.state === "pending" && (v1 ? billMayAct(chainInputFor(c, bill), session.personId) : await engineMayAct(db.pool, flow, tasks, session.personId, today));
    const asDelegate = mine && !v1 && current !== null && !current.eligibleIds.includes(session.personId);
    const inView = q.view === "done" ? flow.state !== "pending" : q.view === "mine" ? mine : q.view === "delegated" ? asDelegate : flow.state === "pending" && !mine;
    if (!inView) continue;
    const deadline = current?.deadline ?? null;
    rows.push({
      flowId: flow.id, taskId: current?.id ?? null, subjectType: flow.subjectType, subjectId: flow.subjectId, entityId: flow.entityId,
      title: bill ? `${c.suppliers.get(bill.supplierId)?.name ?? "Bill"} ${bill.number}` : `${flow.subjectType.replace(/_/g, " ")} ${flow.subjectId}`,
      amount: flow.amount, step: current === null ? null : current.position + 1, stepsTotal: tasks.length, state: flow.state,
      warnings: bill ? [...warningsFor(c, bill)] : [], deadline, overdue: deadline !== null && deadline < today, submittedAt: flow.submittedAt,
    });
  }
  const kept = rows.filter((r) => (q.kind === undefined || r.subjectType === q.kind) && (q.entityId === undefined || r.entityId === q.entityId)
    && (q.amountFrom === undefined || (r.amount?.cents ?? 0) >= q.amountFrom) && (q.amountTo === undefined || (r.amount?.cents ?? 0) <= q.amountTo)
    && (q.overdue === undefined || r.overdue === (q.overdue === "true")));
  const start = q.cursor ?? 0;
  const page = kept.slice(start, start + INBOX_PAGE);
  return { items: page, nextCursor: start + INBOX_PAGE < kept.length ? String(start + INBOX_PAGE) : null };
}

export async function getApprovalFlow(ctx: UseCaseContext, flowId: string): Promise<FlowAnswer> {
  const { session, db, now, today } = callOf(ctx);
  const read = await withTransaction(db, (client) => readFlow(client, client, session, flowId, now));
  return flowAnswer(db.pool, session, read.flow, read.tasks, today);
}
