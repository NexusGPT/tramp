import type { SignedFileLink } from "@tramp/contracts";
import type { UseCaseContext } from "../../../ports/index.js";
import { zip } from "../../../usecases/export-month/zip.js";
import { AP_AGING_BUCKETS, EXPORT_LINK_SECONDS } from "../constants.js";
import { amountText, csvOf } from "../csv.js";
import { newV2Id } from "../db.js";
import { ApAgingQuery, parseInput } from "../inputs.js";
import { agingBills, agingSummary } from "./ap-aging.js";
import { callOf } from "./context.js";

/**
 * GET /v1/reports/ap-aging/zip (exportApAging, REP-28): a ZIP of the two CSVs (summary by supplier, detailed by
 * bill) as of a date, stored beside the database and answered as a signed link, never as an attachment.
 */
export async function exportApAging(ctx: UseCaseContext, query: unknown): Promise<{ id: string; asOf: string; fileName: string; link: SignedFileLink; rows: number }> {
  const c = callOf(ctx);
  const input = parseInput(ApAgingQuery, query, "query");
  const asOf = input.asOf ?? c.today;
  const bills = await agingBills(c.sql, c.session.entityIds, asOf);
  const summary = agingSummary(bills);
  const summaryCsv = csvOf(
    ["Supplier", ...AP_AGING_BUCKETS, "Total", "Currency"],
    summary.rows.map((r) => [r.supplier.name, ...AP_AGING_BUCKETS.map((b) => amountText(r.buckets[b].cents)), amountText(r.total.cents), "EUR"]),
  );
  const detailCsv = csvOf(
    ["Entity", "Supplier", "Bill number", "Due", "Days past due", "Bucket", "Amount", "Currency"],
    bills.map((b) => [b.entity.name, b.supplier.name, b.number, b.dueOn, b.daysPastDue, b.bucket, amountText(b.amount.cents), "EUR"]),
  );
  const fileName = `ap-aging-${asOf}.zip`;
  const bytes = zip(
    [
      { name: `ap-aging-summary-${asOf}.csv`, bytes: Buffer.from(summaryCsv) },
      { name: `ap-aging-detailed-${asOf}.csv`, bytes: Buffer.from(detailCsv) },
    ],
    c.now,
  );
  const id = newV2Id("xfl");
  const key = `exports/reports/${c.session.organisationId}/${id}/${fileName}`;
  await ctx.ports.files.put({ key, bytes, contentType: "application/zip" });
  const link = await ctx.ports.files.signedRead({ key, fileName, contentType: "application/zip", expiresInSeconds: EXPORT_LINK_SECONDS });
  return { id, asOf, fileName, link, rows: bills.length };
}
