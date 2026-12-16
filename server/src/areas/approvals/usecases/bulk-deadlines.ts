import { percentHalfUp } from "@tramp/contracts";
import { z } from "zod";
import type { UseCaseContext } from "../../../ports/context.js";
import { ApiFailure } from "../../../ports/http.js";
import { BULK_APPROVE_MAX } from "../domain/constants.js";
import { decisionsOf } from "../store/decisions.js";
import { callOf, parsed, readFlow, withTransaction } from "./common.js";
import { decideWith } from "./decide.js";
import { flowAnswer } from "./flow-view.js";
import { visibleFlows } from "./inbox.js";

/**
 * Bulk approve (APR-46, at most BULK_APPROVE_MAX rows): each row is one approve, in its own transaction, with no
 * warning on screen; a row whose subject has a warning is skipped with "has a warning" (HR-APR-13), never approved.
 * And the two dashboard numbers of rule 18.
 */
const BulkBody = z.object({ items: z.array(z.object({ flowId: z.string().regex(/^aflw_[0-9a-z]{6,40}$/), taskId: z.string().regex(/^atsk_[0-9a-z]{6,40}$/) }).strict()).min(1).max(BULK_APPROVE_MAX) }).strict();
const DeadlineQuery = z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), entityId: z.string().regex(/^ent_[0-9a-z]{6,40}$/).optional() }).strict();

export async function bulkApprove(ctx: UseCaseContext, rawBody: unknown) {
  const b = parsed(BulkBody, rawBody, "body");
  const { session, db, now, today } = callOf(ctx);
  const approved: Array<{ flowId: string; taskId: string }> = [];
  const skipped: Array<{ flowId: string; taskId: string; code: string; why: string }> = [];
  for (const item of b.items) {
    try {
      const read = await withTransaction(db, (client) => readFlow(client, client, session, item.flowId, now));
      const view = await flowAnswer(db.pool, session, read.flow, read.tasks, today);
      if (view.subject.warnings.length > 0) {
        skipped.push({ ...item, code: "conflict", why: `has a warning (${view.subject.warnings.join(", ")}): open it to approve` });
        continue;
      }
      await decideWith(db, session, { now, today }, item.flowId, "approved", { taskId: item.taskId, warningsShown: [], reason: null, asException: false, widen: true });
      approved.push(item);
    } catch (e) {
      if (!(e instanceof ApiFailure)) throw e;
      skipped.push({ ...item, code: e.code, why: e.message });
    }
  }
  return { id: approved[0]?.flowId ?? b.items[0]!.flowId, approved, skipped };
}

/** Rule 18: "Steps within deadline" over the tasks with a deadline closed in the period; "Overdue now" by entity. */
export async function getDeadlineSummary(ctx: UseCaseContext, rawQuery: unknown) {
  const q = parsed(DeadlineQuery, rawQuery, "query");
  const { session, db, today } = callOf(ctx);
  const flows = (await visibleFlows(db.pool, session)).filter((x) => q.entityId === undefined || x.flow.entityId === q.entityId);
  const tasks = flows.flatMap((x) => x.tasks.map((t) => ({ ...t, entityId: x.flow.entityId })));
  const closedAt = new Map<string, string>();
  for (const d of await decisionsOf(db.pool, session.organisationId, tasks.map((t) => t.id))) closedAt.set(d.taskId, d.at.slice(0, 10));
  const closed = tasks.filter((t) => t.deadline !== null && t.state !== "waiting" && closedAt.has(t.id) && closedAt.get(t.id)! >= q.from && closedAt.get(t.id)! <= q.to);
  const within = closed.filter((t) => closedAt.get(t.id)! <= t.deadline!).length;
  const overdue = new Map<string, number>();
  for (const t of tasks) if (t.state === "waiting" && t.deadline !== null && today > t.deadline) overdue.set(t.entityId, (overdue.get(t.entityId) ?? 0) + 1);
  return {
    from: q.from, to: q.to,
    stepsWithinDeadline: { percent: closed.length === 0 ? null : percentHalfUp(within, closed.length), within, closed: closed.length },
    overdueNow: [...overdue].map(([entityId, count]) => ({ entityId, count })),
  };
}
