import { z } from "zod";
import { ApiFailure } from "../../ports/index.js";
import { DATASETS } from "./catalogue/datasets.js";
import { AMOUNT_FIELD, CHARTS } from "./catalogue/types.js";
import type { Dataset } from "./catalogue/types.js";
import { REPORT_MAX_GROUPINGS, REPORT_MAX_GROUPS_SHOWN, REPORT_MAX_MEASURES } from "./constants.js";

/**
 * `ReportDefinition` (docs/spec/dashboards.md section 5, `[proposed]`). The contract keeps request bodies open until
 * the area freezes them (docs/CONTRACT-V2.md "Requests"); this is that frozen shape, handed back to the contract seat.
 */
const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Filter = z
  .object({ field: z.string().min(1), op: z.enum(["is", "is_not", "in", "gte", "lte", "contains"]), value: z.union([z.string().min(1).max(200), z.array(z.string().min(1).max(200)).min(1).max(100)]) })
  .strict();
const DateFilter = z.object({ field: z.string().min(1), from: IsoDate.nullable().default(null), to: IsoDate.nullable().default(null), primary: z.boolean().default(false) }).strict();

export const ReportDefinition = z
  .object({
    dataset: z.string().min(1),
    measures: z.array(z.string().min(1)).min(1).max(REPORT_MAX_MEASURES),
    groupBy: z.array(z.string().min(1)).max(REPORT_MAX_GROUPINGS).default([]),
    timeGrain: z.enum(["day", "week", "month", "quarter", "year"]).nullable().default(null),
    filters: z.array(Filter).max(20).default([]),
    dateFilters: z.array(DateFilter).max(5).default([]),
    sort: z.object({ by: z.string().min(1), dir: z.enum(["asc", "desc"]) }).strict().nullable().default(null),
    limit: z.number().int().min(1).max(REPORT_MAX_GROUPS_SHOWN).default(REPORT_MAX_GROUPS_SHOWN),
    chart: z.enum(CHARTS).default("table"),
  })
  .strict();
export type ReportDefinition = z.infer<typeof ReportDefinition>;

type Problem = { path: string; problem: string };

/** Parses any input into a definition, naming every wrong field (error `invalid`, section 6 runReport). */
export function parseDefinition(input: unknown, at = "definition"): ReportDefinition {
  const parsed = ReportDefinition.safeParse(input);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => ({ path: `/${[at, ...i.path].join("/")}`, problem: i.message }));
    throw new ApiFailure("invalid", "the report definition does not match its shape", { fields });
  }
  return parsed.data;
}

/** Checks every key against the catalogue and the chart rules; answers the dataset. */
export function checkDefinition(def: ReportDefinition, at = "definition"): Dataset {
  const problems: Problem[] = [];
  const ds = DATASETS[def.dataset];
  if (ds === undefined) throw new ApiFailure("invalid", `no dataset '${def.dataset}' in the catalogue`, { fields: [{ path: `/${at}/dataset`, problem: "unknown dataset" }] });
  const dims = new Set(ds.dimensions.map((d) => d.key));
  const dates = new Set(ds.dates.map((d) => d.key));
  const measures = new Set(ds.measures.map((m) => m.key));
  def.measures.forEach((m, i) => measures.has(m) || problems.push({ path: `/${at}/measures/${i}`, problem: `no measure '${m}' in ${ds.key}` }));
  def.groupBy.forEach((g, i) => dims.has(g) || problems.push({ path: `/${at}/groupBy/${i}`, problem: `no grouping '${g}' in ${ds.key}` }));
  def.filters.forEach((f, i) => {
    const amount = f.field === AMOUNT_FIELD;
    if (!amount && !dims.has(f.field)) problems.push({ path: `/${at}/filters/${i}/field`, problem: `no filter '${f.field}' in ${ds.key}` });
    if (amount && (f.op !== "gte" && f.op !== "lte")) problems.push({ path: `/${at}/filters/${i}/op`, problem: "the amount takes gte or lte" });
    if (amount && (Array.isArray(f.value) || !/^\d{1,15}$/.test(f.value))) problems.push({ path: `/${at}/filters/${i}/value`, problem: "the amount is whole cents" });
    if (!amount && (f.op === "gte" || f.op === "lte")) problems.push({ path: `/${at}/filters/${i}/op`, problem: "gte and lte apply to the amount; dates use dateFilters" });
    if (f.op === "in" && !Array.isArray(f.value)) problems.push({ path: `/${at}/filters/${i}/value`, problem: "in takes a list" });
    if (f.op !== "in" && Array.isArray(f.value)) problems.push({ path: `/${at}/filters/${i}/value`, problem: `${f.op} takes one value` });
  });
  def.dateFilters.forEach((d, i) => dates.has(d.field) || problems.push({ path: `/${at}/dateFilters/${i}/field`, problem: `no date '${d.field}' in ${ds.key}` }));
  if (def.dateFilters.filter((d) => d.primary).length > 1) problems.push({ path: `/${at}/dateFilters`, problem: "one primary date filter at most" });
  if (new Set(def.groupBy).size !== def.groupBy.length) problems.push({ path: `/${at}/groupBy`, problem: "a grouping is named twice" });
  if (def.chart === "pie" && def.groupBy.length + (def.timeGrain ? 1 : 0) > 1) problems.push({ path: `/${at}/chart`, problem: "a pie shows one grouping; a bar shows two" });
  if (def.chart === "sankey" && def.groupBy.length !== 2) problems.push({ path: `/${at}/chart`, problem: "a sankey needs two groupings" });
  if (def.sort !== null && !measures.has(def.sort.by) && !dims.has(def.sort.by) && def.sort.by !== "period") problems.push({ path: `/${at}/sort/by`, problem: `cannot sort by '${def.sort.by}'` });
  if (def.sort !== null && measures.has(def.sort.by) && !def.measures.includes(def.sort.by)) problems.push({ path: `/${at}/sort/by`, problem: "sort by a measure of the report" });
  if (def.sort !== null && dims.has(def.sort.by) && !def.groupBy.includes(def.sort.by)) problems.push({ path: `/${at}/sort/by`, problem: "sort by a grouping of the report" });
  if (def.sort !== null && def.sort.by === "period" && def.timeGrain === null) problems.push({ path: `/${at}/sort/by`, problem: "sort by period needs a time grain" });
  if (problems.length > 0) throw new ApiFailure("invalid", `the report definition names ${problems.length} thing(s) the catalogue does not allow`, { fields: problems });
  return ds;
}

/** The primary date field: the one marked primary, else the first date filter, else the dataset's first date. */
export function primaryDate(def: ReportDefinition, ds: Dataset): string {
  const key = def.dateFilters.find((d) => d.primary)?.field ?? def.dateFilters[0]?.field ?? ds.dates[0]?.key;
  const field = ds.dates.find((d) => d.key === key);
  if (field === undefined) throw new Error(`dataset ${ds.key} has no date field`);
  return field.sql;
}
