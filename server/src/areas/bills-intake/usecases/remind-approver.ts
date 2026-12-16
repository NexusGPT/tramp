import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { areaPort } from "../../../ports/v2/index.js";
import { REMIND_NEXT_APPROVER_EVERY_HOURS } from "../constants.js";
import { billInScope, partsOf } from "./kit.js";

/**
 * POST /v1/bills/{billId}/remind (remindApprover): one notice to the next approvers of a bill waiting for approval,
 * at most one per REMIND_NEXT_APPROVER_EVERY_HOURS (`conflict`). The notice goes through svc-notices' port
 * (notifications.md): until that part lands the request answers 501 naming it.
 */
export async function remindApprover(ctx: UseCaseContext, billId: string) {
  const { session, sql } = partsOf(ctx);
  const bill = await billInScope(sql, session, billId);
  if (bill.stage !== "to_approve") throw new ApiFailure("conflict", `this bill is ${bill.stage}: only a bill waiting for approval has an approver to remind`);
  const now = ctx.ports.clock.now();
  const recent = await sql<{ n: number }>(
    `SELECT count(*)::int AS n FROM event_log WHERE organisation_id = $1 AND record_id = $2 AND action = 'remindApprover' AND at > $3::timestamptz - make_interval(hours => $4)`,
    [session.organisationId, bill.id, now, REMIND_NEXT_APPROVER_EVERY_HOURS],
  );
  if ((recent[0]?.n ?? 0) > 0) throw new ApiFailure("conflict", `the approvers of this bill were reminded less than ${REMIND_NEXT_APPROVER_EVERY_HOURS} hours ago`);
  const approvers = await sql<{ id: string }>(
    `SELECT p.id FROM person p WHERE p.organisation_id = $1 AND p.status = 'active' AND p.role = 'finance_lead' AND p.id <> coalesce($2, '') ORDER BY p.id`,
    [session.organisationId, bill.created_by],
  );
  const notices = areaPort("notices");
  const sent: string[] = [];
  for (const a of approvers) {
    const n = await notices.send({ organisationId: session.organisationId, entityId: bill.entity_id, recipientPersonId: a.id, kind: "bill_reminder", subjectType: "bill", subjectId: bill.id, facts: { number: bill.number }, dedupeKey: `bill_reminder:${bill.id}:${now.slice(0, 13)}:${a.id}` });
    sent.push(n.noticeId);
  }
  return { id: bill.id, noticeIds: sent };
}
