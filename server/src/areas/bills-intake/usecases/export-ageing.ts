import { z } from "zod";
import { zip } from "../../../usecases/export-month/zip.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { IsoDate } from "../input.js";
import { priceBillRows } from "../fx/price-bills.js";
import type { PriceableRow } from "../fx/price-bills.js";
import { euros, partsOf, storeAndLink, toCsv } from "./kit.js";

/**
 * GET /v1/entities/{entityId}/payables/ageing?asOf= (exportAgeing, bill-pay.md 4.10): the open bills of one entity on a
 * date, per supplier, in the usual buckets of days past due (not yet due, 1-30, 31-60, 61-90, over 90), as a ZIP with
 * one CSV of the totals and one of the bills; answered as a signed link. Open = not paid, rejected or archived.
 */
export const AgeingQuery = z.object({ asOf: IsoDate.optional() }).strict();
const BUCKETS = ["not_due", "1_30", "31_60", "61_90", "over_90"] as const;
const bucketOf = (days: number) => (days <= 0 ? "not_due" : days <= 30 ? "1_30" : days <= 60 ? "31_60" : days <= 90 ? "61_90" : "over_90");

export async function exportAgeing(ctx: UseCaseContext, entityId: string, q: z.infer<typeof AgeingQuery>) {
  const { sql } = partsOf(ctx);
  const asOf = q.asOf ?? ctx.ports.clock.today();
  const raw = await sql<PriceableRow & { supplier: string | null; number: string | null; due_on: string | null; days: number | null }>(
    `SELECT b.id, s.name AS supplier, b.number, b.total_cents::text AS total_cents, b.total_currency, b.vat_cents::text AS vat_cents, b.vat_currency,
            to_char(b.issued_on, 'YYYY-MM-DD') AS issued_on, b.created_at, b.due_on::text AS due_on, ($2::date - b.due_on) AS days
       FROM bill b LEFT JOIN supplier s ON s.id = b.supplier_id
      WHERE b.entity_id = $1 AND b.stage IN ('to_check', 'to_approve', 'to_pay') AND b.created_at::date <= $2::date
      ORDER BY s.name NULLS LAST, b.due_on NULLS LAST, b.id`,
    [entityId, asOf],
  );
  // Euro sums only (docs/CORE-SEAMS-V2.md): a foreign bill at its ECB rate; one with no rate is out of the sums and says so.
  const { rows, originals } = await priceBillRows(raw);
  const totals = new Map<string, Record<string, number>>();
  for (const r of rows.filter((x) => x.total_cents !== null || !originals.has(x.id))) {
    const name = r.supplier ?? "(no supplier)";
    const t = totals.get(name) ?? Object.fromEntries(BUCKETS.map((b) => [b, 0]));
    const bucket = bucketOf(r.days ?? 0);
    t[bucket] = (t[bucket] ?? 0) + Number(r.total_cents ?? 0);
    totals.set(name, t);
  }
  const leftOut = rows.filter((x) => x.total_cents === null && originals.has(x.id)).map((x) => x.id);
  const summary = toCsv([["supplier", ...BUCKETS], ...[...totals].map(([name, t]) => [name, ...BUCKETS.map((b) => euros(t[b] ?? 0))]), ...(leftOut.length > 0 ? [[`not in these euro sums, no ECB rate: ${leftOut.join(" ")}`]] : [])]);
  const own = (id: string) => originals.get(id);
  const detail = toCsv([["bill", "supplier", "number", "total_eur", "own_amount", "own_currency", "rate_date", "due_on", "days_past_due", "bucket"],
    ...rows.map((r) => [r.id, r.supplier, r.number, euros(r.total_cents), own(r.id) ? euros(own(r.id)?.amount.cents ?? null) : euros(r.total_cents), own(r.id)?.amount.currency ?? "EUR", own(r.id)?.rateDate ?? null, r.due_on, r.days, bucketOf(r.days ?? 0)])]);
  const now = ctx.ports.clock.now();
  const bytes = zip([{ name: "ageing-by-supplier.csv", bytes: Buffer.from(summary) }, { name: "open-bills.csv", bytes: Buffer.from(detail) }], now);
  const fileName = `payables-ageing-${asOf}.zip`;
  const download = await storeAndLink(ctx, `exports/${entityId}/ageing-${asOf}-${now.replace(/[^0-9]/g, "").slice(0, 14)}.zip`, fileName, "application/zip", new Uint8Array(bytes));
  return { entityId, asOf, bills: rows.length, suppliers: totals.size, leftOut, download };
}
