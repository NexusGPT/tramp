import { ApiFailure } from "../../../ports/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApAgingQuery, parseInput } from "../inputs.js";
import { agingBills, agingSummary } from "./ap-aging.js";
import type { AgingBill, AgingSummaryRow, BucketTotals } from "./ap-aging.js";
import { callOf } from "./context.js";

export interface ApAging {
  asOf: string;
  detail: boolean;
  totals: BucketTotals;
  /** Summary: one row per supplier (detail false). */
  suppliers: AgingSummaryRow[] | null;
  /** Detailed: one row per unpaid bill (detail true). */
  bills: AgingBill[] | null;
}

/**
 * GET /v1/reports/ap-aging (getApAging, REP-28): unpaid bills in days-past-due buckets as of a date (default: the
 * service clock's today), summary by supplier or detailed by bill. On the demo seed, Delvaux €1,633.46 due
 * 12 Dec shows in "Not yet due" as of 17 Nov.
 */
export async function getApAging(ctx: UseCaseContext, query: unknown): Promise<ApAging> {
  const c = callOf(ctx);
  const input = parseInput(ApAgingQuery, query, "query");
  const asOf = input.asOf ?? c.today;
  if (Number.isNaN(Date.parse(`${asOf}T00:00:00Z`))) throw new ApiFailure("invalid", "asOf is not a date", { fields: [{ path: "/query/asOf", problem: "not a calendar date" }] });
  const bills = await agingBills(c.sql, c.session.entityIds, asOf);
  const detail = input.detail === "true";
  const summary = agingSummary(bills);
  return { asOf, detail, totals: summary.totals, suppliers: detail ? null : summary.rows, bills: detail ? bills : null };
}
