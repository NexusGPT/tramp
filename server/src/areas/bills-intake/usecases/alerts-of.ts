import { BillsApi } from "@tramp/contracts";
import type { z } from "zod";
import { brusselsDateTime } from "../../../ports/clock.js";

type Sql = <R extends import("pg").QueryResultRow>(text: string, values: unknown[]) => Promise<R[]>;
type AlertRow = { id: string; kind: string; severity: string; detail: string | null; dismissed_by: string | null; dismissed_at: Date | null; dismiss_reason: string | null };

/** The bill's alerts (bill-pay.md BILL-72) for the Bill screen (version 1 getBill), open ones first, each with its dismissal. */
export async function alertsOf(sql: Sql, billId: string): Promise<Array<z.infer<typeof BillsApi.BillAlertView>>> {
  const rows = await sql<AlertRow>(`SELECT id, kind, severity, detail, dismissed_by, dismissed_at, dismiss_reason FROM bill_alert WHERE bill_id = $1 ORDER BY dismissed_at NULLS FIRST, id`, [billId]);
  return rows.map((r) => BillsApi.BillAlertView.parse({
    id: r.id, kind: r.kind, severity: r.severity, detail: r.detail, dismissedBy: r.dismissed_by,
    dismissedAt: r.dismissed_at === null ? null : brusselsDateTime(r.dismissed_at), dismissReason: r.dismiss_reason,
  }));
}
