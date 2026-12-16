import type { UseCaseContext } from "../../../ports/index.js";
import { billInScope, partsOf } from "./kit.js";

/**
 * GET /v1/bills/{billId}/activity (getBillActivity): the event rows of the bill ("Every write adds an event_log row;
 * Activity reads it", bill-pay.md section 5), oldest first, with each approval verdict. Out of scope: not_found, the
 * same body as a bill that does not exist (HR-BILL-07; the core checks the scope before this runs too).
 */
export async function getBillActivity(ctx: UseCaseContext, billId: string) {
  const { session, sql } = partsOf(ctx);
  const bill = await billInScope(sql, session, billId);
  const events = await sql<{ id: string; action: string; person_id: string | null; at: string; detail: Record<string, unknown> }>(
    `SELECT id, action, person_id, at, detail FROM event_log WHERE organisation_id = $1 AND record_id = $2 ORDER BY at, id`,
    [session.organisationId, bill.id],
  );
  const approvals = await sql<{ id: string; person_id: string; step: number; verdict: string; reason: string | null; at: string; reset: boolean }>(
    `SELECT id, person_id, step, verdict, reason, at, reset FROM approval WHERE bill_id = $1 AND entity_id = $2 ORDER BY at, id`,
    [bill.id, bill.entity_id],
  );
  return {
    billId: bill.id,
    events: events.map((e) => ({ id: e.id, action: e.action, personId: e.person_id, at: e.at, detail: e.detail })),
    approvals: approvals.map((a) => ({ id: a.id, personId: a.person_id, step: a.step, verdict: a.verdict, reason: a.reason, at: a.at, reset: a.reset })),
  };
}
