import type pg from "pg";
import { newId } from "../../../core/index.js";
import type { Session } from "../../../ports/context.js";
import { ApiFailure } from "../../../ports/http.js";
import { requireBillApprovalGuards } from "../../../ports/v2/index.js";
import type { Verdict } from "../store/decisions.js";
import { stepOneOpenWhileBlocked } from "./chain.js";
import { chainInputFor, decideApprove, decideReject, loadBillContext, sameWarnings, sqlOn, warningsFor } from "./v1.js";
import { scopedApprovalBill } from "./approval-total.js";

/**
 * A decision on a bill under the default policy: version 1's own rows and stages, written as approveBill and
 * rejectBill wrote them (one transaction, the bill row locked, one approval row, then the stage), now naming the
 * flow, task and round (0004). Every bill approval guard runs before any write (core-seams-v2). `widen` applies
 * approvals.md rules 2 and 6 (step 1 opens while only step 2 lacks a finance lead): the version 2 routes pass true;
 * version 1's approve keeps version 1's chain (false). Asking for changes sends the bill back to `to_check` and
 * resets its live approvals (rule 9); version 1 reads no changes_requested row on a bill, so none is written.
 * Answers the flow's end state when this decision ended it.
 */
export interface BillDecision {
  verdict: Verdict;
  warningsShown: readonly string[];
  reason: string | null;
  widen: boolean;
  flow: { id: string; round: number; taskIdOfStep: (step: number) => string | null } | null;
}
const fail = (e: { code: "not_allowed" | "conflict"; message: string; why: string }) => new ApiFailure(e.code, `${e.message} (${e.why})`);

export async function decideBill(client: pg.PoolClient, session: Session, billId: string, d: BillDecision, now: string): Promise<"approved" | "rejected" | "changes_requested" | null> {
  const sql = sqlOn(client);
  const { bill } = await scopedApprovalBill(client, session, billId, true);
  const c = await loadBillContext(sql, session, [bill]);
  const input = chainInputFor(c, bill);
  const me = session.personId;
  const widened = d.widen && stepOneOpenWhileBlocked(input, me);
  const write = async (step: number, verdict: "approved" | "rejected", reason: string | null, shown: readonly string[], stage: string) => {
    await sql(
      `INSERT INTO approval (id, entity_id, bill_id, person_id, step, verdict, reason, warnings_shown, at, reset, subject_type, subject_id, flow_id, task_id, source, on_behalf_of, round)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::text[], $9::timestamptz, false, 'bill', $3, $10, $11, 'person', $4, $12)`,
      [newId("approval"), bill.entityId, bill.id, me, step, verdict, reason, [...shown], now, d.flow?.id ?? null, d.flow?.taskIdOfStep(step) ?? null, d.flow?.round ?? 1],
    );
    await sql(`UPDATE bill SET stage = $1 WHERE id = $2 AND entity_id = ANY($3::text[])`, [stage, bill.id, session.entityIds]);
  };
  if (d.verdict === "approved") {
    const warnings = warningsFor(c, bill);
    const decision = decideApprove(input, me, warnings, d.warningsShown as typeof warnings);
    if (!decision.ok && !(widened && decision.error.why === "needs_finance_lead")) throw fail(decision.error);
    if (!decision.ok && !sameWarnings(d.warningsShown as typeof warnings, warnings)) throw new ApiFailure("conflict", "The warnings of this bill changed. Pull to refresh. (warnings_changed)");
    // HR-PUR-01, PUR-46: every registered bill guard before any write; 403 with its text
    await requireBillApprovalGuards({ billId: bill.id, organisationId: session.organisationId, session, db: client });
    if (!decision.ok) {
      await write(1, "approved", null, warnings, "to_approve");
      return null;
    }
    await write(decision.value.step, "approved", null, decision.value.warningsShown, decision.value.nextStage);
    return decision.value.nextStage === "to_pay" ? "approved" : null;
  }
  const reason = d.reason ?? "";
  const decision = decideReject(input, me, reason);
  if (!decision.ok && !(widened && decision.error.why === "needs_finance_lead")) throw fail(decision.error);
  const step = decision.ok ? decision.value.step : 1;
  if (d.verdict === "rejected") {
    await write(step, "rejected", reason, [], "rejected");
    return "rejected";
  }
  await sql(`UPDATE approval SET reset = true WHERE bill_id = $1 AND entity_id = ANY($2::text[]) AND reset = false`, [bill.id, session.entityIds]);
  await sql(`UPDATE bill SET stage = 'to_check' WHERE id = $1 AND entity_id = ANY($2::text[])`, [bill.id, session.entityIds]);
  return "changes_requested";
}
