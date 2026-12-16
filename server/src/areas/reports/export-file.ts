import { ApiFailure } from "../../ports/index.js";
import { DATASETS } from "./catalogue/datasets.js";
import { DOWNLOAD_MAX_ROWS } from "./constants.js";
import { amountText, csvOf } from "./csv.js";
import type { Sql } from "./db.js";
import { checkDefinition, parseDefinition } from "./definition.js";
import type { ReportDefinition } from "./definition.js";
import { drillDefinition } from "./engine/drill.js";
import { runDefinition } from "./engine/run.js";
import { agingBills, agingSummary } from "./usecases/ap-aging.js";
import { AP_AGING_BUCKETS } from "./constants.js";

/** The export datasets this part builds (section 7 W8 list, the built areas only). */
export const EXPORT_DATASETS = ["spending", "bills", "payments", "ap_aging_summary", "ap_aging_detailed"] as const;
export type ExportDataset = (typeof EXPORT_DATASETS)[number];

export interface ExportFile {
  header: string[];
  rows: Array<Array<string | number>>;
}

/**
 * The rows of one export (section 7 "Exports"): an aggregated export groups only for a chart report; a data-table
 * report, a raw export and a dataset export hold the records. Every row lies in `entityIds` (the scope of the run's
 * person). The CSV total row of an aggregated export equals the screen's total (REP-17).
 */
export async function exportRows(sql: Sql, src: { definition: unknown | null; dataset: ExportDataset | null; content: "aggregated" | "raw"; asOf: string }, entityIds: readonly string[]): Promise<ExportFile> {
  if (src.dataset === "ap_aging_summary" || src.dataset === "ap_aging_detailed") {
    const bills = await agingBills(sql, entityIds, src.asOf);
    if (src.dataset === "ap_aging_detailed") {
      return { header: ["Entity", "Supplier", "Bill number", "Due", "Days past due", "Bucket", "Amount", "Currency"], rows: bills.map((b) => [b.entity.name, b.supplier.name, b.number, b.dueOn, b.daysPastDue, b.bucket, amountText(b.amount.cents), "EUR"]) };
    }
    const s = agingSummary(bills);
    return { header: ["Supplier", ...AP_AGING_BUCKETS, "Total", "Currency"], rows: s.rows.map((r) => [r.supplier.name, ...AP_AGING_BUCKETS.map((b) => amountText(r.buckets[b].cents)), amountText(r.total.cents), "EUR"]) };
  }
  const def: ReportDefinition = src.dataset !== null
    ? parseDefinition({ dataset: src.dataset, measures: ["count"], chart: "table" })
    : parseDefinition(src.definition);
  const ds = checkDefinition(def);
  const raw = src.content === "raw" || src.dataset !== null || def.chart === "table" || def.groupBy.length + (def.timeGrain ? 1 : 0) === 0;
  if (raw) {
    const d = await drillDefinition(sql, { def: { ...def, groupBy: [] , timeGrain: null }, ds, entityIds, period: null, groups: {}, periodStart: null, max: DOWNLOAD_MAX_ROWS });
    if (d.truncated) throw new ApiFailure("not_built", `an export over ${DOWNLOAD_MAX_ROWS} rows becomes a run and a notice; that path needs the store 'export_run' (contract-fix-v2)`);
    return { header: ["Id", "Date", DATASETS[ds.key]?.label ?? "Name", "Entity", "Amount", "Currency"], rows: d.rows.map((r) => [r.id, r.date, r.label, r.entity, amountText(r.amount.cents), r.amount.currency]) };
  }
  const result = await runDefinition(sql, def, ds, entityIds, null);
  const header = [...result.groupBy.map((g) => g.label), ...(def.timeGrain ? ["Period"] : []), ...result.measures.map((m) => m.label)];
  const cell = (v: number | { cents: number }): string | number => (typeof v === "number" ? v : amountText(v.cents));
  const rows = result.rows.map((r) => [...r.groups.map((g) => g.label), ...(def.timeGrain ? [r.period ?? ""] : []), ...result.measures.map((m) => cell(r.values[m.key] ?? 0))]);
  const total = ["Total", ...Array(Math.max(0, result.groupBy.length - 1 + (def.timeGrain ? 1 : 0))).fill(""), ...result.measures.map((m) => cell(result.total[m.key] ?? 0))];
  return { header, rows: [...rows, total] };
}

export function exportBytes(file: ExportFile): Uint8Array {
  return csvOf(file.header, file.rows);
}
