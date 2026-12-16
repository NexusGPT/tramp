import { AMOUNT_FIELD } from "../catalogue/types.js";
import type { Dataset, Dimension } from "../catalogue/types.js";
import type { ReportDefinition } from "../definition.js";
import { primaryDate } from "../definition.js";

/** A period of a run: the primary date between `from` and `to` (both included, YYYY-MM-DD). */
export interface Period {
  from: string | null;
  to: string | null;
}

/** The time grains, by enum value: never request text in the query. */
export const GRAIN_SQL: Readonly<Record<NonNullable<ReportDefinition["timeGrain"]>, string>> = {
  day: "'day'",
  week: "'week'",
  month: "'month'",
  quarter: "'quarter'",
  year: "'year'",
};

/** LIKE wildcards of a contains filter are matched literally. */
function likeOf(text: string): string {
  return `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

export interface Where {
  text: string;
  values: unknown[];
}

/**
 * The WHERE clause of a run, a drill or an export. The FIRST condition is always the scope: the dataset's entity
 * column must lie in the caller's entityIds (section 7 "Who sees what"), so no filter of the request can widen it.
 * Every value is a parameter; every column comes from the catalogue constants.
 */
export function whereOf(input: {
  def: ReportDefinition;
  ds: Dataset;
  entityIds: readonly string[];
  period: Period | null;
  /** Drill: the clicked group values, by dimension key, and the clicked period start. */
  match?: { groups: Readonly<Record<string, string>>; periodStart: string | null };
}): Where {
  const { def, ds } = input;
  const values: unknown[] = [];
  const p = (v: unknown): string => {
    values.push(v);
    return `$${values.length}`;
  };
  const parts = [`${ds.scopeSql} = ANY(${p([...input.entityIds])}::text[])`];
  if (ds.baseWhere !== null) parts.push(ds.baseWhere);
  const dimOf = (key: string): Dimension | undefined => ds.dimensions.find((d) => d.key === key);
  for (const f of def.filters) {
    if (f.field === AMOUNT_FIELD) {
      const cents = Number(f.value);
      parts.push(`${ds.record.amountSql} ${f.op === "gte" ? ">=" : "<="} ${p(cents)}`);
      continue;
    }
    const d = dimOf(f.field);
    if (d === undefined) throw new Error(`whereOf: unchecked filter field ${f.field}`);
    if (f.op === "is") parts.push(`${d.keySql} = ${p(f.value)}`);
    else if (f.op === "is_not") parts.push(`${d.keySql} IS DISTINCT FROM ${p(f.value)}`);
    else if (f.op === "in") parts.push(`${d.keySql} = ANY(${p(f.value)}::text[])`);
    else if (f.op === "contains") parts.push(`${d.labelSql} ILIKE ${p(likeOf(String(f.value)))}`);
  }
  for (const df of def.dateFilters) {
    const field = ds.dates.find((d) => d.key === df.field);
    if (field === undefined) throw new Error(`whereOf: unchecked date field ${df.field}`);
    if (df.from !== null) parts.push(`${field.sql} >= ${p(df.from)}::date`);
    if (df.to !== null) parts.push(`${field.sql} <= ${p(df.to)}::date`);
  }
  const date = primaryDate(def, ds);
  if (input.period?.from) parts.push(`${date} >= ${p(input.period.from)}::date`);
  if (input.period?.to) parts.push(`${date} <= ${p(input.period.to)}::date`);
  if (input.match) {
    for (const [key, value] of Object.entries(input.match.groups)) {
      const d = dimOf(key);
      if (d === undefined || !def.groupBy.includes(key)) throw new Error(`whereOf: drill on a grouping the report lacks: ${key}`);
      parts.push(`${d.keySql} = ${p(value)}`);
    }
    if (input.match.periodStart !== null && def.timeGrain !== null) {
      parts.push(`date_trunc(${GRAIN_SQL[def.timeGrain]}, ${date}) = ${p(input.match.periodStart)}::date`);
    }
  }
  return { text: parts.join(" AND "), values };
}
