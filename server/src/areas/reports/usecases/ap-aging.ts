import type { Sql } from "../db.js";
import { centsOf } from "../db.js";
import { AP_AGING_BUCKETS } from "../constants.js";
import type { ApAgingBucket } from "../constants.js";

/** One unpaid bill as of a date (REP-28). */
export interface AgingBill {
  billId: string;
  entity: { id: string; name: string };
  supplier: { id: string; name: string };
  number: string;
  dueOn: string;
  daysPastDue: number;
  bucket: ApAgingBucket;
  amount: { cents: number; currency: "EUR" };
}
export type BucketTotals = Record<ApAgingBucket, { cents: number; currency: "EUR" }>;
export interface AgingSummaryRow {
  supplier: { id: string; name: string };
  buckets: BucketTotals;
  total: { cents: number; currency: "EUR" };
}

/** The bucket of a number of days past due (AP_AGING_BUCKETS): due today or later is "not yet due". */
export function bucketOf(daysPastDue: number): ApAgingBucket {
  if (daysPastDue <= 0) return "not_yet_due";
  if (daysPastDue <= 30) return "days_1_30";
  if (daysPastDue <= 60) return "days_31_60";
  if (daysPastDue <= 90) return "days_61_90";
  return "over_90";
}

function emptyBuckets(): BucketTotals {
  return Object.fromEntries(AP_AGING_BUCKETS.map((b) => [b, { cents: 0, currency: "EUR" as const }])) as BucketTotals;
}

/**
 * The unpaid bills of the caller's scope as of `asOf` (stages to_check, to_approve, to_pay): a bill paid or rejected
 * is not owed. Days past due count calendar days from the due date to `asOf`.
 */
export async function agingBills(sql: Sql, entityIds: readonly string[], asOf: string): Promise<AgingBill[]> {
  const rows = await sql<{ id: string; entity_id: string; entity_name: string; supplier_id: string; supplier_name: string; number: string; due_on: string; days: number; cents: string }>(
    `SELECT b.id, b.entity_id, e.name AS entity_name, b.supplier_id, s.name AS supplier_name, b.number, to_char(b.due_on, 'YYYY-MM-DD') AS due_on,
            ($2::date - b.due_on)::int AS days, b.total_cents::text AS cents
       FROM bill b JOIN entity e ON e.id = b.entity_id JOIN supplier s ON s.id = b.supplier_id
      WHERE b.entity_id = ANY($1::text[]) AND b.stage IN ('to_check', 'to_approve', 'to_pay') AND b.created_at::date <= $2::date
      ORDER BY b.due_on, b.id`,
    [[...entityIds], asOf],
  );
  return rows.map((r) => ({
    billId: r.id,
    entity: { id: r.entity_id, name: r.entity_name },
    supplier: { id: r.supplier_id, name: r.supplier_name },
    number: r.number,
    dueOn: r.due_on,
    daysPastDue: Math.max(0, r.days),
    bucket: bucketOf(r.days),
    amount: { cents: centsOf(r.cents), currency: "EUR" },
  }));
}

/** The summary: one row per supplier with its buckets, and the totals per bucket. */
export function agingSummary(bills: readonly AgingBill[]): { rows: AgingSummaryRow[]; totals: BucketTotals } {
  const bySupplier = new Map<string, AgingSummaryRow>();
  const totals = emptyBuckets();
  for (const b of bills) {
    const row = bySupplier.get(b.supplier.id) ?? { supplier: b.supplier, buckets: emptyBuckets(), total: { cents: 0, currency: "EUR" as const } };
    row.buckets[b.bucket].cents += b.amount.cents;
    row.total.cents += b.amount.cents;
    totals[b.bucket].cents += b.amount.cents;
    bySupplier.set(b.supplier.id, row);
  }
  return { rows: [...bySupplier.values()].sort((a, b) => b.total.cents - a.total.cents || a.supplier.name.localeCompare(b.supplier.name)), totals };
}
