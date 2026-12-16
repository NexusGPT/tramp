import type { Bill } from "@tramp/contracts";
import type pg from "pg";
import type { z } from "zod";
import { dbOf, notFound, sessionOf, withTransaction } from "../../../core/index.js";
import type { Session, UseCaseContext } from "../../../ports/context.js";
import { ApiFailure } from "../../../ports/http.js";
import { syncBillFlows } from "../bill/adopt.js";
import { BILL } from "../bill/subjects.js";
import { BILL_SELECT, loadBillContext, sqlOn, type BillRowDb } from "../bill/v1.js";
import { approvalBillsOf } from "../bill/approval-total.js";
import { openFlow } from "../engine/open.js";
import type { Q } from "../domain/subjects.js";
import { flowById, tasksOf, type Flow, type Task } from "../store/flows.js";

/** What every use case of this part takes from the call: the session, the database, the service clock. */
export function callOf(ctx: UseCaseContext) {
  return { session: sessionOf(ctx), db: dbOf(ctx), now: ctx.ports.clock.now(), today: ctx.ports.clock.today() };
}

/** A body or query checked against this part's frozen shape; a refusal names each field (APR-48: `reason`). */
export function parsed<T>(schema: z.ZodType<T>, value: unknown, at: "body" | "query"): T {
  const r = schema.safeParse(value ?? {});
  if (!r.success) throw new ApiFailure("invalid", `the request does not match the contract: ${r.error.issues.map((i) => `/${at}/${i.path.join("/")}`).join(", ")}`, { fields: r.error.issues.map((i) => ({ path: `/${at}/${i.path.join("/")}`, problem: i.message })) });
  return r.data;
}

/** Rule 14: a flow is read when its entity is in the person's scope, or one of its tasks names them. */
export function flowVisible(flow: Flow, tasks: readonly Task[], session: Session): boolean {
  return session.entityIds.includes(flow.entityId) || tasks.some((t) => t.eligibleIds.includes(session.personId));
}

/**
 * Brings the flows of these bills in line with version 1 (bill/adopt.ts), one bill at a time under an advisory lock,
 * so two calls at once adopt a bill once. `billIds` null: every bill of the scope that is waiting or has approvals.
 */
export async function syncBills(client: pg.PoolClient, session: Session, now: string, billIds: readonly string[] | null): Promise<void> {
  const sql = sqlOn(client);
  const rows = await sql<BillRowDb>(
    `${BILL_SELECT} WHERE entity_id = ANY($1::text[]) AND ($2::text[] IS NULL OR id = ANY($2::text[]))
       AND (stage = 'to_approve' OR id IN (SELECT bill_id FROM approval) OR id IN (SELECT subject_id FROM approval_flow WHERE subject_type = 'bill')) ORDER BY id`,
    [session.entityIds, billIds],
  );
  for (const row of rows) {
    await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [`approval-bill:${row.id}`]);
    // a foreign bill at its euro value, or its own amount with no rate (two steps)
    const bill: Bill = (await approvalBillsOf([row])).bills[0]!;
    const c = await loadBillContext(sql, session, [bill]);
    await syncBillFlows(client, session, [bill], c, async (b, version) => {
      const subject = await BILL.load(client, { organisationId: session.organisationId, subjectId: b.id });
      if (subject !== null) await openFlow(client, { organisationId: session.organisationId, subjectType: "bill", row: subject, version, round: 1, now, today: now.slice(0, 10) });
    });
  }
}

/** The flow and its tasks, in scope (else the one not_found), its bill brought in line first. */
export async function readFlow(db: Q, client: pg.PoolClient | null, session: Session, flowId: string, now: string, lock = false): Promise<{ flow: Flow; tasks: Task[] }> {
  const found = await flowById(db, session.organisationId, flowId);
  if (found === null) throw notFound();
  if (found.subjectType === "bill" && client !== null && session.entityIds.includes(found.entityId)) await syncBills(client, session, now, [found.subjectId]);
  const flow = await flowById(db, session.organisationId, flowId, lock);
  if (flow === null) throw notFound();
  const tasks = await tasksOf(db, session.organisationId, [flow.id]);
  if (!flowVisible(flow, tasks, session)) throw notFound();
  return { flow, tasks };
}

export { withTransaction };
