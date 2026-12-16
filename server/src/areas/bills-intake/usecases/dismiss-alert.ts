import { z } from "zod";
import { notFound } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { billInScope, partsOf } from "./kit.js";

/**
 * POST /v1/bills/{billId}/alerts/{alertId}/dismiss (dismissAlert, BILL-73): a red alert is dismissed only with a
 * reason (blank is no reason: `invalid`); a yellow one may go without. The alert must belong to that bill.
 */
export const DismissBody = z.object({ reason: z.string().max(500).optional() }).strict();

interface AlertRow {
  id: string;
  organisation_id: string;
  bill_id: string;
  kind: string;
  severity: "yellow" | "red";
  detail: string | null;
  dismissed_by: string | null;
  dismissed_at: string | null;
  dismiss_reason: string | null;
}

export async function dismissAlert(ctx: UseCaseContext, billId: string, alertId: string, body: z.infer<typeof DismissBody>) {
  const { session, sql } = partsOf(ctx);
  await billInScope(sql, session, billId);
  const alert = (await sql<AlertRow>(`SELECT * FROM bill_alert WHERE id = $1 AND bill_id = $2 AND organisation_id = $3`, [alertId, billId, session.organisationId]))[0];
  if (alert === undefined) throw notFound();
  const reason = body.reason?.trim() ?? "";
  if (alert.severity === "red" && reason.length === 0) {
    throw new ApiFailure("invalid", "a red alert is dismissed only with a reason", { fields: [{ path: "/body/reason", problem: "required for a red alert" }] });
  }
  const rows =
    alert.dismissed_at !== null
      ? [alert]
      : await sql<AlertRow>(`UPDATE bill_alert SET dismissed_by = $2, dismissed_at = $3::timestamptz, dismiss_reason = $4 WHERE id = $1 RETURNING *`, [alertId, session.personId, ctx.ports.clock.now(), reason.length > 0 ? reason : null]);
  const a = rows[0] as AlertRow;
  return { id: a.id, organisationId: a.organisation_id, billId: a.bill_id, kind: a.kind, severity: a.severity, detail: a.detail, dismissedBy: a.dismissed_by, dismissedAt: a.dismissed_at, dismissReason: a.dismiss_reason };
}
